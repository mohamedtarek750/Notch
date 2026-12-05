"""Read projections for the instructor Question Bank."""

from collections import Counter

from apps.knowledge.ids import bank_objective_id
from apps.reference.models import RefEvidenceChunk, RefMaterialVersion
from apps.reference.records import RecordRepository
from apps.reference.schemas import to_json

from . import bank, bank_runs
from .pagination import paginate
from .services import require_course
from .upload_storage import open_original_pdf

KINDS = ("choice", "critique", "transfer")


def published_items(items):
    return [
        item
        for item in items
        if item.data.approved and not item.data.protected and item.data.kind in KINDS
    ]


def membership(item):
    return item.bank or "practice"


def concept_for(item):
    return bank_objective_id(item.conceptId) if item.conceptId else item.objectiveId


def summary(account, course):
    access = require_course(account, course)
    bank.auto_approve_drafts(course)
    accepted, _ = bank.recheck_jobs(course)
    repo = RecordRepository()
    all_items = repo.list_items(course)
    items = published_items(all_items)
    all_item_ids = {item.id for item in all_items}
    pending = Counter(
        accepted[proposal.id]
        for proposal in repo.list_knowledge_proposals(course, "pending")
        if proposal.id in accepted and f"item-{proposal.id}" not in all_item_ids
    )
    concepts = {concept.id: concept for concept in bank.local_concepts(repo, course)}
    concept_keys = {bank_objective_id(cid) for cid in concepts}
    stats = {}
    for section in ("practice", "exam"):
        rows = [row.data for row in items if membership(row.data) == section]
        counts = Counter(concept_for(row) for row in rows)
        stats[section] = {
            "total": len(rows) + pending[section],
            "approved": len(rows),
            "pending": pending[section],
            "covered": len(concept_keys & counts.keys()),
            "by_type": dict(Counter(row.kind for row in rows)),
            "by_difficulty": dict(Counter(row.difficulty for row in rows)),
            "by_concept": dict(counts),
        }
    settings = bank.settings_for(repo, course)
    return {
        "settings": {
            "kinds": settings["kinds"],
            "difficulty": settings["difficulty"],
            "per_concept": settings["perConcept"],
            "style_notes": settings["styleNotes"] if access.can_review else "",
            "exemplars": settings["exemplars"] if access.can_review else [],
        },
        "coverage": {
            "objectives_total": len(concepts),
            "objectives_measurable": len(
                concept_keys & {concept_for(row.data) for row in items}
            ),
            "drafts_pending": sum(pending.values()),
            "items_approved": len(items),
        },
        "banks": stats,
        "catalog": bank_runs.concept_catalog(repo, course, concepts),
        "exam_style": bank.exam_style_for(repo, course) if access.can_review else None,
    }


def sources_for(repo, course, items):
    cited = {eid for item in items for eid in item.data.evidenceIds}
    if not cited:
        return {}
    major = repo.get_course(course).data.majorId
    siblings = {row.course_id for row in repo.list_courses(major)} if major else set()
    chunks = list(
        RefEvidenceChunk.objects.filter(
            id__in=cited,
            course_id__in=siblings | {course},
            status="approved",
        ).values(
            "id",
            "course_id",
            "version_id",
            "page",
            "section",
            "text_content",
            "language",
        )
    )
    versions = {
        (row["course_id"], row["id"]): row
        for row in RefMaterialVersion.objects.filter(
            id__in={chunk["version_id"] for chunk in chunks},
            course_id__in=siblings | {course},
            rights__displayExcerpt=True,
        ).values("course_id", "id", "role", "title", "metadata")
    }
    pdf_available = {}
    sources = {}
    for chunk in chunks:
        local = chunk["course_id"] == course
        version = versions.get((chunk["course_id"], chunk["version_id"]))
        if not version or (not local and version["role"] != "umbrella"):
            continue
        version_id = version["id"]
        if local and version_id not in pdf_available:
            source, reason = open_original_pdf(
                (version["metadata"] or {}).get("upload_id")
            )
            if source:
                source.close()
            pdf_available[version_id] = reason is None
        sources[chunk["id"]] = {
            "id": chunk["id"],
            "version_id": version_id,
            "title": version["title"],
            "page": chunk["page"],
            "section": chunk["section"],
            "excerpt": chunk["text_content"][:1200],
            "language": "ar" if chunk["language"] == "ar" else "en",
            "pdf_available": local and pdf_available[version_id],
        }
    return sources


def repository(account, course, query):
    require_course(account, course, review=True)
    bank.auto_approve_drafts(course)
    repo = RecordRepository()
    rows = sorted(
        published_items(repo.list_items(course)),
        key=lambda row: (row.created_at, row.id),
        reverse=True,
    )
    page, cursor = paginate(
        rows, query, scope=f"question-items:{course}", key=lambda row: row.id
    )
    sources = sources_for(repo, course, page)
    return {
        "items": [
            {
                "id": row.id,
                "bank": membership(row.data),
                "kind": row.data.kind,
                "concept_id": concept_for(row.data),
                "difficulty": row.data.difficulty,
                "stem": to_json(row.data.stem),
                "options": [
                    {"id": option.id, "label": to_json(option.label)}
                    for option in row.data.options
                ],
                "key": row.data.key,
                "feedback": to_json(row.data.feedback),
                "steps": to_json(row.data.steps or []),
                "hints": to_json(row.data.hints),
                "sources": [
                    sources[eid] for eid in row.data.evidenceIds if eid in sources
                ],
                "created_at": row.created_at.isoformat(),
            }
            for row in page
        ],
        "next_cursor": cursor,
    }
