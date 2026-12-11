"""Course question-bank coverage and server-planned engine requests."""

import logging
from collections import Counter

from django.db import connection, transaction
from django.http import Http404
from rest_framework.exceptions import APIException

from apps.accounts.services import audit
from apps.jobs.models import IN_FLIGHT, EngineJob
from apps.jobs.service import ResultInvalid, enqueue, question_draft_result
from apps.knowledge.ids import catalog_objective_ids, concept_id, is_catalog_objective
from apps.reference.managers import require_tenant_id
from apps.reference.models import RefEvidenceChunk, RefMaterialVersion
from apps.reference.records import RecordRepository
from apps.reference.schemas import to_json

from .services import audit_id, require_course

logger = logging.getLogger(__name__)

class BankConflict(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "No uncovered objective with approved evidence is available."


# The reference parses settings with a zod schema, which returns keys in these orders. Postgres
# jsonb does not keep key order ({"easy", "hard", "medium"} on read), so a plan built from stored
# settings must use the schema order or it differs from the reference plan and the engine refuses
# the job as stale_source.
KIND_ORDER = ("choice", "critique", "open", "transfer")
LEVEL_ORDER = ("easy", "medium", "hard")


def settings_for(repo, course_id):
    saved = repo.get_qb_settings(course_id)
    if saved:
        data = to_json(saved.data)
        settings = {
            key: data[key]
            for key in ("kinds", "difficulty", "perConcept", "styleNotes", "exemplars")
        }
        settings["kinds"] = {
            key: settings["kinds"][key]
            for key in KIND_ORDER
        }
        settings["difficulty"] = {
            key: settings["difficulty"][key] for key in LEVEL_ORDER
        }
        settings["kinds"]["open"] = 0  # D18 also applies to legacy settings.
        return settings
    return {
        "kinds": {"choice": 3, "critique": 1, "open": 0, "transfer": 0},
        "difficulty": {"easy": 1, "medium": 2, "hard": 1},
        "perConcept": 3,
        "styleNotes": "",
        "exemplars": [],
    }


def local_concepts(repo, course_id):
    release = repo.latest_graph_release(course_id)
    return (
        [c for c in release.data.graph.concepts if not c.extra.get("importedFrom")]
        if release
        else []
    )


def exam_style_for(repo, course_id):
    row = repo.get_qb_settings(course_id)
    if row is None:
        return {"style_notes": "", "exemplars": []}
    style = row.data.examStyle or row.data
    return {"style_notes": style.styleNotes, "exemplars": style.exemplars}


@transaction.atomic
def save_exam_style(account, course_id, style):
    require_course(account, course_id, review=True)
    repo = RecordRepository()
    repo.lock_catalog()
    saved = repo.get_qb_settings(course_id)
    options = to_json(saved.data) if saved else settings_for(repo, course_id)
    repo.save_qb_settings(course_id, {
        **options,
        "examStyle": {"styleNotes": style["style_notes"], "exemplars": style["exemplars"]},
    })
    audit(account, "staff.question_bank_exam_style_saved", "course", audit_id(course_id))
    return exam_style_for(repo, course_id)


def evidence_for(repo, course_id, concepts):
    course = repo.get_course(course_id)
    major = course.data.majorId if course else None
    siblings = (
        [row.course_id for row in repo.list_courses(major)] if major else [course_id]
    )
    versions = RefMaterialVersion.objects.filter(
        course_id__in=siblings,
        current_version=True,
        rights__sendToModel=True,
        rights__displayExcerpt=True,
    ).values("id", "course_id", "role")
    allowed = {
        (v["course_id"], v["id"]): v["role"]
        for v in versions
        if v["course_id"] == course_id or v["role"] == "umbrella"
    }
    cited = {eid for concept in concepts for eid in concept.evidenceIds}
    rows = RefEvidenceChunk.objects.filter(
        course_id__in=siblings,
        id__in=cited,
        status="approved",
    ).values("id", "course_id", "version_id", "page")
    rows = [r for r in rows if (r["course_id"], r["version_id"]) in allowed]
    rows.sort(
        key=lambda r: (
            allowed[(r["course_id"], r["version_id"])] != "instructor",
            r["page"] is None,
            r["page"] or 0,
            r["id"],
        )
    )
    return {
        c.id: [r["id"] for r in rows if r["id"] in c.evidenceIds][:4] for c in concepts
    }


def recheck_jobs(course_id):
    accepted, removed = {}, set()
    for job in EngineJob.objects.filter(
        course_id=course_id, kind="question_draft", status="completed"
    ):
        try:
            checked = question_draft_result(job)
        except ResultInvalid:
            continue  # A malformed result must not prevent other jobs from publishing.
        bank = "exam" if job.payload.get("bank") == "exam" else "practice"
        accepted.update(dict.fromkeys(checked["accepted"], bank))
        removed.update(row["id"] for row in checked["removed"])
    return accepted, removed


def unapproved_drafts(repo, course_id):
    items = {item.id for item in repo.list_items(course_id)}
    return [
        p.id
        for p in repo.list_knowledge_proposals(course_id, "pending")
        if p.data.kind == "question-bank" and f"item-{p.id}" not in items
    ]


def draft_targets_release(repo, course_id, draft, released):
    if not draft:
        return False
    objective = draft.get("objectiveId") or ""
    target = draft.get("conceptId") or concept_id(objective)
    if not target:
        target = next((row.data.conceptId for row in repo.list_objectives(course_id)
                       if row.data.objectiveId == objective), None)
    return target in released


def auto_approve_drafts(course_id, *, wait=False, background=False):
    """No manual review: approve every draft that passes Django's checkItem re-run.
    Progress reads may wait for publication to distinguish contention from failure.
    Callers holding the catalog lock must use the default non-blocking mode."""
    try:
        with transaction.atomic():
            with connection.cursor() as cursor:
                lock = "pg_advisory_xact_lock" if wait else "pg_try_advisory_xact_lock"
                cursor.execute(
                    f"SELECT {lock}(hashtext(%s))",
                    [f"{require_tenant_id()}:{course_id}:auto-drafts"],
                )
                if not wait and not cursor.fetchone()[0]:
                    if background:
                        raise RuntimeError("Question approval is already running.")
                    return 0
            repo = RecordRepository()
            waiting = unapproved_drafts(repo, course_id)
            if not waiting:
                return 0
            accepted, _ = recheck_jobs(course_id)  # D34: failing drafts are removed here
            release = repo.latest_graph_release(course_id)
            released = {concept.id for concept in release.data.graph.concepts} if release else set()
            proposals = {proposal.id: proposal.data.item for proposal in repo.list_knowledge_proposals(course_id, "pending")
                         if proposal.data.kind == "question-bank"}
            approved = 0
            for record_id in waiting:
                if record_id not in accepted:
                    continue
                draft = proposals.get(record_id)
                if not draft_targets_release(repo, course_id, draft, released):
                    continue
                try:
                    with transaction.atomic():  # one bad draft does not block the others
                        if repo.approve_question_draft(course_id, record_id, bank=accepted[record_id]) is None:
                            continue
                        audit(
                            None,
                            "staff.question_draft_auto_approved",
                            "item",
                            audit_id(f"course:{course_id}:draft:{record_id}"),
                        )
                except Exception as error:
                    if background:
                        raise
                    logger.warning(
                        "automatic approval of a question draft failed: %s",
                        type(error).__name__,
                    )
                    continue
                approved += 1
            return approved
    except Exception as error:  # never fail the read that triggered this
        if background:
            raise
        logger.warning(
            "automatic question approval failed for course %s: %s",
            course_id,
            type(error).__name__,
        )
        return 0


def draft_projection(record_id, raw, status):
    """Explicit reviewer response; never reuse this projection for students."""
    return {
        "id": record_id,
        "objective_id": raw["objectiveId"],
        "kind": raw["kind"],
        "bank": raw.get("bank") or "practice",
        "difficulty": raw["difficulty"],
        "status": status,
        "stem": raw["stem"],
        "options": raw["options"],
        "key": raw["key"],
    }


def list_drafts(account, course_id, status=None):
    require_course(account, course_id, review=True)
    auto_approve_drafts(course_id)
    accepted, _ = recheck_jobs(course_id)
    repo = RecordRepository()
    items = {item.id: item for item in repo.list_items(course_id)}
    seen, rows = set(), []
    for proposal in repo.list_knowledge_proposals(course_id):
        if proposal.data.kind != "question-bank":
            continue
        item_id = f"item-{proposal.id}"
        item = items.get(item_id)
        if item is not None and item.data.approved:
            raw, state = to_json(item.data), "approved"
            seen.add(item_id)
        elif proposal.id in accepted and proposal.data.status in {
            "pending",
            "approved",
            "rejected",
        }:
            raw = proposal.data.item
            state = (
                "draft" if proposal.data.status == "pending" else proposal.data.status
            )
        else:
            continue
        if raw["kind"] in {"choice", "critique", "transfer"} and (
            status is None or state == status
        ):
            rows.append(
                (
                    proposal.created_at,
                    proposal.id,
                    draft_projection(proposal.id, raw, state),
                )
            )
    for item in items.values():
        if (
            item.id in seen
            or not item.data.approved
            or item.data.kind not in {"choice", "critique", "transfer"}
        ):
            continue
        if status is None or status == "approved":
            rows.append(
                (
                    item.created_at,
                    item.id,
                    draft_projection(item.id, to_json(item.data), "approved"),
                )
            )
    return [row for _, _, row in sorted(rows, key=lambda entry: (entry[0], entry[1]))]


def allocate(weights, total):
    """Reference largest-remainder allocation; ties keep declared key order."""
    positive = {key: value for key, value in weights.items() if value > 0}
    weight_sum = sum(positive.values())
    if not weight_sum:
        raise BankConflict("Question-bank weights must include a positive weight.")
    counts = {key: value * total // weight_sum for key, value in positive.items()}
    remainder = sorted(positive, key=lambda key: -(positive[key] * total % weight_sum))
    for key in remainder[: total - sum(counts.values())]:
        counts[key] += 1
    return [key for key, count in counts.items() for _ in range(count)]


def concept_plan(concept, settings, offset):
    kinds = allocate(
        {key: settings["kinds"][key] for key in KIND_ORDER}, settings["perConcept"]
    )
    levels = allocate(
        {key: settings["difficulty"][key] for key in LEVEL_ORDER}, settings["perConcept"]
    )
    return [
        {"objective_id": concept, "kind": kind, "difficulty": levels[(i + offset) % len(levels)]}
        for i, kind in enumerate(kinds)
    ]


def job_projection(job):
    return {
        "id": str(job.pk),
        "kind": job.kind,
        "status": job.status,
        "result": None,
        "error_code": job.error_code,
        "created_at": job.created_at,
        "completed_at": job.completed_at,
    }


@transaction.atomic
def start_drafts(account, course_id, data, idempotency_key):
    require_course(account, course_id, review=True)
    if idempotency_key:
        existing = EngineJob.objects.filter(
            course_id=course_id,
            idempotency_key=idempotency_key,
            status__in=IN_FLIGHT,
        ).first()
        if existing:
            if (
                existing.kind != "question_draft"
                or existing.requested_by != account.ref_user_id
            ):
                raise BankConflict("Idempotency key is already in use.")
            return job_projection(existing)
    repo = RecordRepository()
    # D38: requests name bank objectives `c:<concept_id>`; the engine gets concept ids, never a
    # catalog objective id (the hand-seeded demo graph uses those, so it cannot be drafted from).
    catalog = catalog_objective_ids(repo.list_objectives(course_id))
    concepts = [
        c
        for c in local_concepts(repo, course_id)
        if not is_catalog_objective(c.id, catalog)
    ]
    requested = list(dict.fromkeys(concept_id(o) for o in data["objective_ids"]))
    known = {c.id for c in concepts}
    if None in requested or set(requested) - known:
        raise Http404
    items = repo.list_items(course_id)
    selected = [c for key in requested for c in concepts if c.id == key]
    evidence = evidence_for(repo, course_id, selected)
    if not selected or any(not evidence[c.id] for c in selected):
        raise BankConflict
    settings = settings_for(repo, course_id)
    offsets = Counter(i.data.conceptId for i in items)
    plan = [entry for c in selected for entry in concept_plan(c.id, settings, offsets[c.id])]
    # generateBank reads stored settings; pin D18 defaults before the engine sees them.
    repo.lock_catalog()
    saved = repo.get_qb_settings(course_id)
    repo.save_qb_settings(course_id, (to_json(saved.data) if saved else {}) | settings)
    job = enqueue(
        kind="question_draft",
        course_id=course_id,
        requested_by=account.ref_user_id,
        payload={
            "objective_ids": [c.id for c in selected],
            "settings": settings,
            "plan": plan,
            "evidence_ids": list(
                dict.fromkeys(eid for c in selected for eid in evidence[c.id])
            ),
        },
        idempotency_key=idempotency_key,
    )
    audit(account, "staff.question_drafts_started", "engine_job", audit_id(job.pk))
    return job_projection(job)


@transaction.atomic
def review_drafts(account, course_id, data):
    require_course(account, course_id, review=True)
    repo = RecordRepository()
    ids = list(dict.fromkeys(data["ids"]))
    proposals = {
        p.id: p
        for p in repo.list_knowledge_proposals(course_id)
        if p.data.kind == "question-bank"
    }
    if any(record_id not in proposals for record_id in ids):
        raise Http404
    accepted, removed = recheck_jobs(course_id)
    release = repo.latest_graph_release(course_id)
    released = {concept.id for concept in release.data.graph.concepts} if release else set()
    reviewed = 0
    for record_id in ids:
        if record_id in removed:
            audit(
                account,
                "staff.question_draft_invalid",
                "item",
                audit_id(f"course:{course_id}:draft:{record_id}"),
            )
            continue  # D34: failing drafts are removed, never approved.
        if record_id not in accepted:
            raise BankConflict("Draft has not passed validation.")
        if data["decision"] == "approve":
            if not draft_targets_release(repo, course_id, proposals[record_id].data.item, released):
                raise BankConflict("The draft's concept is not in the released graph.")
            if repo.approve_question_draft(course_id, record_id, bank=accepted[record_id]) is None:
                raise Http404
        else:
            if repo.get_item(course_id, f"item-{record_id}") is not None:
                raise BankConflict("Only unapproved drafts can be rejected.")
            if not repo.remove_question_draft(course_id, record_id):
                raise Http404
        action = "approved" if data["decision"] == "approve" else "rejected"
        audit(
            account,
            f"staff.question_draft_{action}",
            "item",
            audit_id(f"course:{course_id}:draft:{record_id}"),
        )
        reviewed += 1
    return {
        "approved": reviewed if data["decision"] == "approve" else 0,
        "rejected": reviewed if data["decision"] == "reject" else 0,
    }
