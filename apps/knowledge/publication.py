from datetime import timedelta

from django.db.models import F, Max
from django.utils import timezone

from apps.core.middleware import tenant_context
from apps.jobs.models import EngineJob
from apps.reference.managers import require_tenant_id
from apps.staff.bank import auto_approve_drafts

from .auto import auto_publish_graph
from .models import ConceptEvaluation, PublicationWork

MAX_FAILURES = 3
RECONCILE_AFTER = timedelta(minutes=5)


def reconcile(kind):
    tenant_id = require_tenant_id()
    if kind in (None, "graph"):
        for course_id in ConceptEvaluation.objects.order_by().values_list("course_id", flat=True).distinct():
            PublicationWork.objects.get_or_create(tenant_id=tenant_id, course_id=course_id, kind="graph")
    if kind == "graph":
        return
    completed = EngineJob.objects.filter(kind="question_draft", status="completed").order_by()
    for source in completed.values("course_id").annotate(latest=Max("completed_at")):
        course_id, latest = source["course_id"], source["latest"]
        work, _ = PublicationWork.objects.get_or_create(
            tenant_id=tenant_id, course_id=course_id, kind="bank", defaults={"source_at": latest},
        )
        if latest and (work.source_at is None or latest > work.source_at):
            PublicationWork.objects.filter(pk=work.pk, generation=work.generation).update(
                source_at=latest, failures=0, next_attempt=timezone.now(), generation=F("generation") + 1,
            )


def run_publication_pass(kind=None):
    with tenant_context():
        reconcile(kind)
        due = PublicationWork.objects.filter(next_attempt__lte=timezone.now())
        if kind:
            due = due.filter(kind=kind)
        ready = list(due.order_by("next_attempt").values_list("pk", flat=True))
    for pk in ready:
        with tenant_context():
            work = PublicationWork.objects.select_for_update(skip_locked=True).filter(
                pk=pk, next_attempt__lte=timezone.now(),
            ).first()
            if not work:
                continue
            work.generation += 1
            work.next_attempt = timezone.now() + timedelta(minutes=2)
            work.save(update_fields=["generation", "next_attempt"])
        error = ""
        try:
            with tenant_context():
                if work.kind == "graph":
                    error = auto_publish_graph(work.course_id, background=True) or ""
                    if not error:
                        PublicationWork.objects.filter(course_id=work.course_id, kind="bank",
                            next_attempt__gt=timezone.now()).update(
                                next_attempt=timezone.now(), generation=F("generation") + 1,
                            )
                else:
                    auto_approve_drafts(work.course_id, background=True)
        except Exception:
            error = "Background publication failed."
        failures = work.failures + 1 if error else 0
        delay = timedelta(seconds=15 * 2 ** (failures - 1)) if error and failures < MAX_FAILURES else RECONCILE_AFTER
        with tenant_context():
            PublicationWork.objects.filter(pk=pk, generation=work.generation).update(
                failures=failures if failures < MAX_FAILURES else 0,
                next_attempt=timezone.now() + delay, error=error,
            )
