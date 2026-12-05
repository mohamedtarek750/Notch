"""Course thresholds and review decisions for scored concept revisions."""

from django.db import transaction
from django.http import Http404

from apps.accounts.services import audit
from apps.reference.models import RefRecord
from apps.staff.models import CourseSetting
from apps.staff.services import audit_id, require_course

from .ids import edge_id
from .models import ConceptEvaluation, ConceptHistory, PublicationWork
from .services import PREREQUISITE_KIND, KnowledgeConflict


def threshold(course_id):
    value = CourseSetting.objects.filter(course_id=course_id).values_list("auto_approval_threshold", flat=True).first()
    return 80 if value is None else value


def extracted(proposal):
    return proposal.get("extracted") or proposal.get("graph") or {}


def score(evaluation, concept_id):
    value = evaluation.results.get(concept_id, {}).get("score") if evaluation else None
    return value if type(value) is int and 0 <= value <= 100 else None


def concept_state(evaluation, concept_id, _minimum):
    value = score(evaluation, concept_id)
    classification = evaluation.classifications.get(concept_id, {}) if evaluation else {}
    decision = evaluation.decisions.get(concept_id) if evaluation else None
    failure = None
    if evaluation is None:
        state = "needs_approval"
        failure = "scoring_not_available"
    elif concept_id in evaluation.published_ids:
        state = "published"
    elif decision in ("reject", "override_reject"):
        state = "rejected"
    elif decision in ("approve", "override_approve"):
        state = "awaiting_publication"
    elif value is None and evaluation.status in ("queued", "processing"):
        state = "scoring"
    elif value is None:
        state = "needs_approval"
        failure = evaluation.results.get(concept_id, {}).get("error") or evaluation.error_code or "scoring_failed"
    elif classification.get("requires_review") is False:
        state = "awaiting_publication"
    else:
        state = "needs_approval"
    result = {"status": state, "confidence": value, "scoring_error": failure}
    if classification:
        result["applied_threshold"] = classification.get("threshold")
    if evaluation and evaluation.attempt_number:
        result["attempt_number"] = evaluation.attempt_number
        result["override_available"] = value is None and evaluation.status == "failed"
    return result


def proposals(course_id):
    return RefRecord.objects.filter(course_id=course_id, kind="knowledge_proposal", data__kind=PREREQUISITE_KIND)


def confidence_overview(account, course_id):
    require_course(account, course_id, review=True)
    problem = PublicationWork.objects.filter(course_id=course_id, kind="graph").values_list("error", flat=True).first()
    minimum = threshold(course_id)
    evaluations = {e.proposal_id: e for e in ConceptEvaluation.objects.filter(course_id=course_id)}
    history = {}
    for item in ConceptHistory.objects.filter(course_id=course_id).order_by("-occurred_at", "-id"):
        entries = history.setdefault((item.proposal_id, item.concept_id), [])
        if len(entries) < 10:
            entries.append({"kind": item.kind, "occurred_at": item.occurred_at})
    concepts = []
    for proposal in proposals(course_id).filter(id__in=evaluations).order_by("-created_at", "-id"):
        evaluation = evaluations[proposal.id]
        concepts.extend(
            {
                "id": c["id"], "label": c["label"],
                "proposal_id": proposal.id,
                "history": history.get((proposal.id, c["id"]), []),
                **concept_state(evaluation, c["id"], minimum),
            }
            for c in extracted(proposal.data).get("concepts", [])
        )
    return {"threshold": minimum, "concepts": concepts, "publish_error": problem or None}


def lock_course(course_id):
    from .auto import claim

    if not claim(course_id, "graph"):
        raise KnowledgeConflict("Publication is in progress. Try again shortly.")


@transaction.atomic
def save_threshold(account, course_id, value):
    require_course(account, course_id, review=True)
    from .auto import claim

    if not claim(course_id, "threshold"):
        raise KnowledgeConflict("Confidence classification is in progress. Try again shortly.")
    CourseSetting.objects.update_or_create(course_id=course_id, defaults={"auto_approval_threshold": value})
    audit(account, "knowledge.confidence_threshold_saved", "course", audit_id(course_id))
    return {"threshold": value, "publish_error": None}


@transaction.atomic
def decide(account, course_id, proposal_id, concept_id, decision, justification=""):
    require_course(account, course_id, review=True)
    lock_course(course_id)
    evaluation = ConceptEvaluation.objects.select_for_update().filter(course_id=course_id, proposal_id=proposal_id).first()
    proposal = proposals(course_id).filter(id=proposal_id).first()
    if proposal is None or concept_id not in {c["id"] for c in extracted(proposal.data).get("concepts", [])}:
        raise Http404
    if evaluation is None:
        raise KnowledgeConflict("This extraction has no confidence evaluation.")
    if concept_id in evaluation.published_ids:
        raise KnowledgeConflict("This concept revision is already published.")
    override = score(evaluation, concept_id) is None
    if override and (evaluation.status != "failed" or not evaluation.attempt_number or not justification.strip()):
        raise KnowledgeConflict("A terminal scoring failure and justification are required.")
    stored_decision = f"override_{decision}" if override else decision
    previous = evaluation.decisions.get(concept_id)
    if previous:
        if previous == stored_decision:
            return {"id": concept_id, "proposal_id": proposal_id,
                    **concept_state(evaluation, concept_id, threshold(course_id))}
        raise KnowledgeConflict("This concept revision already has a decision.")
    evaluation.decisions[concept_id] = stored_decision
    evaluation.save(update_fields=["decisions"])
    ConceptHistory.objects.create(
        tenant_id=evaluation.tenant_id, course_id=course_id, proposal_id=proposal_id, concept_id=concept_id,
        kind=stored_decision, detail={"reviewer": account.ref_user_id, "justification": justification if override else None,
                                     "score": score(evaluation, concept_id),
                                     "threshold": evaluation.classifications.get(concept_id, {}).get("threshold")},
    )
    audit(account, f"knowledge.concept_{decision}", "course", audit_id(course_id))
    evaluation.refresh_from_db()
    return {"id": concept_id, "proposal_id": proposal_id, **concept_state(evaluation, concept_id, threshold(course_id))}


def publication_candidates(course_id, proposal_id=None):
    evaluations = ConceptEvaluation.objects.select_for_update().filter(course_id=course_id)
    if proposal_id is not None:
        evaluations = evaluations.filter(proposal_id=proposal_id)
    rows = {e.proposal_id: e for e in evaluations.order_by("proposal_id")}
    minimum = threshold(course_id)
    for proposal in proposals(course_id).filter(id__in=rows).order_by("created_at", "id"):
        evaluation = rows[proposal.id]
        if proposal.data.get("status") in ("rejected", "published"):
            continue
        source = extracted(proposal.data)
        concepts = source.get("concepts", [])
        current = set(evaluation.published_ids)
        ready = current | {c["id"] for c in concepts
                           if concept_state(evaluation, c["id"], minimum)["status"] == "awaiting_publication"}
        additions = ready - current
        if not additions:
            continue
        edges = (proposal.data.get("graph") or source).get("edges", [])
        concepts = [{k: v for k, v in c.items() if k != "identityCandidates"} for c in concepts]
        edges = [{**e, "proposalEdgeId": edge_id(e["from"], e["to"])} for e in edges]
        graph = {
            "concepts": [c for c in concepts if c["id"] in additions],
            "edges": [e for e in edges if {e["from"], e["to"]} <= ready and {e["from"], e["to"]} & additions],
        }
        yield proposal, evaluation, ready, concepts, edges, graph
