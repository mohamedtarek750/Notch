"""Automatic publication for background work and existing instructor paths.

Each step is:
- idempotent: it only acts on proposals that are still pending or approved;
- serialised per course: a second request that arrives meanwhile skips instead of waiting;
- isolated: it runs in a savepoint and never raises, so a read request cannot fail because of it.
The technical checks stay: a cycle or a concept without approved evidence is never published.
"""

import logging

from django.db import connection, transaction
from rest_framework.exceptions import APIException

from apps.accounts.services import audit
from apps.reference.managers import require_tenant_id
from apps.reference.models import RefRecord
from apps.staff.services import audit_id

from .models import ConceptEvaluation
from .services import PREREQUISITE_KIND, publish_release

logger = logging.getLogger(__name__)
FAILED = "The graph could not be published automatically."


def claim(course_id, step):
    """Per-course, per-step transaction lock; False when another request holds it."""
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_try_advisory_xact_lock(hashtext(%s))",
                       [f"{require_tenant_id()}:{course_id}:auto-{step}"])
        return cursor.fetchone()[0]


def reason(error):
    detail = getattr(error, "detail", None)
    if isinstance(detail, dict):
        detail = next(iter(detail.values()), None)
    if isinstance(detail, list):
        detail = detail[0] if detail else None
    return str(detail) if detail else FAILED


def auto_publish_graph(course_id, *, background=False):
    """Process each scored revision separately so a bad graph cannot block other lectures."""
    try:
        with transaction.atomic():
            if not claim(course_id, "graph"):
                if background:
                    return "Graph publication is already running."
                return None
            problem = None
            pending = RefRecord.objects.filter(course_id=course_id, kind="knowledge_proposal",
                                               data__kind=PREREQUISITE_KIND, data__status__in=("pending", "approved")).values("id")
            revisions = list(ConceptEvaluation.objects.filter(course_id=course_id, proposal_id__in=pending)
                             .order_by("created_at", "proposal_id").values_list("proposal_id", flat=True))
            for proposal_id in revisions:
                try:
                    with transaction.atomic():
                        release = publish_release(course_id, None, proposal_id=proposal_id, required=False)
                        if release is not None:
                            audit(None, "knowledge.graph_auto_published", "graph_release", audit_id(release.id))
                except APIException as error:
                    problem = problem or reason(error)
            return problem
    except Exception as error:  # never fail the read that triggered this
        logger.warning("automatic graph publication failed for course %s: %s", course_id, type(error).__name__)
        return FAILED


def finalize_course(course_id):
    """Preserve existing instructor finalization. Student paths use released data only."""
    from apps.staff.bank import auto_approve_drafts

    problem = auto_publish_graph(course_id)
    auto_approve_drafts(course_id)
    return problem
