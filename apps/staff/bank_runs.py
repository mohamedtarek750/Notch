"""Persist generation runs in the existing per-concept engine jobs."""

from collections import Counter

from django.db import transaction
from django.http import Http404
from rest_framework.exceptions import ValidationError

from apps.accounts.services import audit
from apps.jobs.models import IN_FLIGHT, EngineJob
from apps.jobs.service import ResultInvalid, enqueue, job_result, question_draft_result
from apps.knowledge.ids import catalog_objective_ids, concept_id, is_catalog_objective
from apps.reference.models import RefEvidenceChunk, RefMaterialVersion
from apps.reference.records import RecordRepository
from apps.reference.schemas import to_json

from . import bank
from .models import MaterialOrder
from .services import audit_id, require_course

QUOTA = {"provider_quota", "budget_exceeded"}


def targets(repo, course):
    catalog = catalog_objective_ids(repo.list_objectives(course))
    return {
        c.id: c
        for c in bank.local_concepts(repo, course)
        if not is_catalog_objective(c.id, catalog)
    }


def options(account, course):
    require_course(account, course, review=True)
    repo = RecordRepository()
    return concept_catalog(repo, course, targets(repo, course))


def concept_catalog(repo, course, concepts):
    evidence = bank.evidence_for(repo, course, list(concepts.values()))
    cited = {eid for concept in concepts.values() for eid in concept.evidenceIds}
    versions = RefMaterialVersion.objects.filter(
        course_id=course,
        role="instructor",
        current_version=True,
    ).values("id", "title", "source_key")
    numbers = dict(
        MaterialOrder.objects.filter(course_id=course).values_list(
            "source_key", "lecture_number"
        )
    )
    lectures = {
        row["id"]: {
            "id": row["id"],
            "title": row["title"],
            "number": numbers.get(row["source_key"]),
        }
        for row in versions
    }
    locations = {
        row["id"]: {"lecture_id": row["version_id"], "page": row["page"]}
        for row in RefEvidenceChunk.objects.filter(
            course_id=course,
            status="approved",
            id__in=cited,
            version_id__in=lectures,
        ).values("id", "version_id", "page")
    }
    used = {row["lecture_id"] for row in locations.values()}
    return {
        "concepts": [
            {
                "id": f"c:{c.id}",
                "label": to_json(c.label),
                "available": bool(evidence[c.id]),
                "locations": [
                    locations[eid] for eid in c.evidenceIds if eid in locations
                ],
            }
            for c in concepts.values()
        ],
        "lectures": sorted(
            (row for key, row in lectures.items() if key in used),
            key=lambda row: (
                row["number"] is None,
                row["number"] or 0,
                row["title"],
                row["id"],
            ),
        ),
    }


def jobs(course, run_id=None):
    rows = EngineJob.objects.filter(
        course_id=course, kind="question_draft", payload__has_key="run"
    )
    return rows if run_id is None else rows.filter(payload__run__id=str(run_id))


def projected(course, run_id=None, *, wait_for_approval=False):
    if run_id is None:
        last = (
            jobs(course)
            .filter(payload__run__position=0)
            .order_by("-created_at", "-id")
            .first()
        )
        if not last:
            return None
        run_id = last.payload["run"]["id"]
    rows = list(jobs(course, run_id).order_by("created_at", "id"))
    if not rows:
        raise Http404
    bank.auto_approve_drafts(course, wait=wait_for_approval)
    repo = RecordRepository()
    concepts = targets(repo, course)
    published = {item.id for item in repo.list_items(course) if item.data.approved}
    quota_positions = [
        row.payload["run"]["position"]
        for row in rows
        if row.status == "failed"
        and row.error_code in QUOTA
        and not row.payload["run"].get("acknowledged")
    ]
    blocked_after = min(quota_positions, default=None)
    prior_published = Counter()
    active = {}
    for row in rows:
        position = row.payload["run"]["position"]
        concept = row.payload["objective_ids"][0]
        reasons = []
        approvals = 0
        if row.status == "completed":
            try:
                result = job_result(row)
                approvals = sum(
                    f"item-{item['id']}" in published for item in result["items"]
                )
                checked = question_draft_result(row)
                reasons = [
                    entry["reason"] for entry in result["dropped"] + checked["removed"]
                ]
            except ResultInvalid:
                reasons = ["invalid_result"]
        if row.payload["run"].get("superseded"):
            prior_published[position] += approvals
            continue
        status = row.status
        planned = row.payload["settings"]["perConcept"]
        if status == "completed" and approvals < planned:
            status = "partial" if approvals else "failed"
            if not reasons:
                reasons = ["publication_failed"]
        if status in ("failed", "cancelled") and not reasons:
            reasons = [row.error_message or row.error_code or status]
        if (
            status == "queued"
            and blocked_after is not None
            and position > blocked_after
        ):
            status = "paused"
        active[position] = {
            "objective_id": f"c:{concept}",
            "label": to_json(concepts[concept].label) if concept in concepts else None,
            "status": status,
            "reasons": list(dict.fromkeys(reasons)),
            "published": approvals,
            "planned": planned,
            "job": row,
        }
    entries = []
    for position, entry in sorted(active.items()):
        prior = prior_published[position]
        projection = {key: value for key, value in entry.items() if key != "job"}
        projection["published"] += prior
        projection["planned"] += prior
        if prior and projection["status"] in {"failed", "cancelled"}:
            projection["status"] = "partial"
        entries.append(projection)
    return (
        {
            "id": str(run_id),
            "bank": rows[0].payload.get("bank", "practice"),
            "concepts": entries,
            "running": any(entry["status"] in IN_FLIGHT for entry in entries),
            "paused": sum(entry["status"] == "paused" for entry in entries),
        },
        active,
        rows,
    )


def progress(account, course):
    require_course(account, course, review=True)
    run = projected(course, wait_for_approval=True)
    return run[0] if run else None


def enqueue_concepts(account, course, run_id, selections, request_id, destination):
    repo = RecordRepository()
    concepts = targets(repo, course)
    if any(cid not in concepts for _, cid, _ in selections):
        raise Http404
    evidence = bank.evidence_for(
        repo, course, [concepts[cid] for _, cid, _ in selections]
    )
    if any(not ids for ids in evidence.values()):
        raise bank.BankConflict(
            "At least one selected concept no longer has approved evidence."
        )
    offsets = Counter(item.data.conceptId for item in repo.list_items(course))
    for position, cid, settings in selections:
        job = enqueue(
            "question_draft",
            course,
            account.ref_user_id,
            {
                "objective_ids": [cid],
                "settings": settings,
                "plan": bank.concept_plan(cid, settings, offsets[cid]),
                "evidence_ids": evidence[cid],
                "bank": destination,
                "run": {"id": str(run_id), "position": position},
            },
            idempotency_key=f"bank:{request_id}:{position}",
        )
        audit(account, "staff.question_drafts_started", "engine_job", audit_id(job.pk))


@transaction.atomic
def start(account, course, data):
    require_course(account, course, review=True)
    RecordRepository().lock_catalog()
    if jobs(course, data["id"]).filter(requested_by=account.ref_user_id).exists():
        return projected(course, data["id"])[0]
    if (
        jobs(course, data["id"]).exists()
        or jobs(course).filter(status__in=IN_FLIGHT).exists()
    ):
        raise bank.BankConflict("A generation run already has unfinished concepts.")
    repo = RecordRepository()
    settings = bank.settings_for(repo, course)
    style = (
        bank.exam_style_for(repo, course)
        if data["bank"] == "exam"
        else {"style_notes": "", "exemplars": []}
    )
    settings.update(
        kinds={
            "choice": data["kinds"]["choice"],
            "critique": data["kinds"]["critique"],
            "open": 0,
            "transfer": data["kinds"]["transfer"],
        },
        difficulty={key: data["difficulty"][key] for key in ("easy", "medium", "hard")},
        perConcept=data["per_concept"],
        styleNotes=style["style_notes"],
        exemplars=style["exemplars"],
    )
    selected = list(dict.fromkeys(concept_id(value) for value in data["objective_ids"]))
    if None in selected or len(selected) != data["confirmed_calls"]:
        raise ValidationError(
            {"objective_ids": ["Confirm the selected concepts and planned calls."]}
        )
    enqueue_concepts(
        account,
        course,
        data["id"],
        [(position, cid, settings) for position, cid in enumerate(selected)],
        data["id"],
        data["bank"],
    )
    return projected(course, data["id"])[0]


@transaction.atomic
def act(account, course, data):
    require_course(account, course, review=True)
    RecordRepository().lock_catalog()
    current = projected(course)
    if not current or current[0]["id"] != str(data["id"]):
        raise Http404
    result, active, rows = current
    request_id = str(data["request_id"])
    if data["request_id"] == data["id"]:
        raise ValidationError({"request_id": ["Provide a distinct action identifier."]})
    if any(
        row.idempotency_key.startswith(f"bank:{request_id}:")
        or row.payload["run"].get("acknowledged") == request_id
        for row in rows
    ):
        return result
    if result["running"]:
        raise bank.BankConflict("Wait for the current concepts to finish.")
    if data["action"] == "resume":
        if result["paused"] != data["confirmed_calls"]:
            raise bank.BankConflict(
                "The number of paused concepts changed. Confirm the new total."
            )
        for row in rows:
            if (
                row.status == "failed"
                and row.error_code in QUOTA
                and not row.payload["run"].get("acknowledged")
            ):
                row.payload["run"]["acknowledged"] = request_id
                row.save(update_fields=["payload"])
        return projected(course, data["id"])[0]

    failed = {
        position: entry
        for position, entry in active.items()
        if entry["status"] in {"partial", "failed", "cancelled"}
    }
    if len(failed) != data["confirmed_calls"]:
        raise bank.BankConflict(
            "The number of failed concepts changed. Confirm the new total."
        )
    selections = []
    for position, entry in failed.items():
        row = entry["job"]
        settings = {
            **row.payload["settings"],
            "perConcept": entry["planned"] - entry["published"],
        }
        selections.append((position, row.payload["objective_ids"][0], settings))
        row.payload["run"]["superseded"] = True
        row.save(update_fields=["payload"])
    enqueue_concepts(
        account, course, data["id"], selections, data["request_id"], result["bank"]
    )
    return projected(course, data["id"])[0]
