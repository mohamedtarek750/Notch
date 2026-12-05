"""Read a lecture and concepts with evidence on that exact material version."""

from django.http import Http404

from apps.accounts.services import course_access
from apps.knowledge import confidence
from apps.knowledge.auto import auto_publish_graph
from apps.knowledge.models import ConceptEvaluation
from apps.reference.models import RefRecord
from apps.reference.records import RecordRepository
from apps.reference.schemas import to_json

from . import uploads


def _concepts_on_pages(graph, pages, state_for):
    return [
        {
            "id": concept["id"],
            "label": concept["label"],
            "summary": concept.get("summary"),
            "pages": source_pages,
            **state_for(concept["id"]),
        }
        for concept in graph.get("concepts", [])
        if (source_pages := sorted({pages[i] for i in concept.get("evidenceIds", []) if i in pages}))
    ]


def _latest_extraction(course_id, source_key, pages):
    proposals = RefRecord.objects.filter(
        course_id=course_id,
        kind="knowledge_proposal",
        data__kind="prerequisite-extraction",
        data__scope__lectureSourceKey=source_key,
    ).order_by("-created_at", "-id").values_list("id", "data")
    for proposal_id, proposal in proposals.iterator():
        if pages.keys() & set(proposal.get("evidenceIds", [])):
            return proposal_id, proposal
    return None


def get_lecture(account, course_id, material_id):
    access = course_access(account, course_id, "instructor")
    row = next(
        (
            row for row in uploads.list_materials(course_id)
            if row["role"] == "instructor" and material_id in (row["id"], row["upload_id"])
        ),
        None,
    )
    if row is None:
        raise Http404
    material = uploads.serialize_material(row, include_source=access.can_review)
    pages = {page["id"]: page["page"] for page in row["pages"]}
    if not pages:
        return {"material": material, "concepts": [], "extraction_complete": False}

    latest = _latest_extraction(course_id, row["source_key"], pages) if access.can_review else None
    proposal_id, proposal = latest or (None, None)
    evaluation = ConceptEvaluation.objects.filter(course_id=course_id, proposal_id=proposal_id).first() if latest else None
    publish_error = None
    if evaluation:
        if evaluation.results and proposal.get("status") in ("pending", "approved"):
            publish_error = auto_publish_graph(course_id)
            evaluation.refresh_from_db()
        minimum = confidence.threshold(course_id)
        concepts = _concepts_on_pages(
            confidence.extracted(proposal), pages,
            lambda cid: {"proposal_id": proposal_id, **confidence.concept_state(evaluation, cid, minimum)},
        )
    elif proposal and proposal.get("status") in {"pending", "approved"}:
        concepts = _concepts_on_pages(
            confidence.extracted(proposal), pages, lambda cid: confidence.concept_state(None, cid, 80),
        )
    else:
        release = RecordRepository().latest_graph_release(course_id)

        def published(cid):
            return {"status": "published", "confidence": None, "scoring_error": None}

        concepts = _concepts_on_pages(to_json(release.data.graph), pages, published) if release else []
        if not concepts and proposal and proposal.get("status") == "published":
            concepts = _concepts_on_pages(proposal.get("graph") or {}, pages, published)
    return {"material": material, "concepts": concepts, "extraction_complete": bool(proposal or concepts), "publish_error": publish_error}
