"""Learning Studio labs (D-LS4): the instructor enables a developer-built lab per published concept."""

from django.db import transaction
from rest_framework.exceptions import ValidationError

from apps.accounts.services import audit
from apps.reference.records import RecordRepository
from apps.reference.schemas import LAB_IDS, to_json

from .services import audit_id, require_course

LAB_TITLES = {
    "function-derivative": {"en": "Function and derivative explorer", "ar": "مستكشف الدالة والمشتقة"},
    "activation-gradient": {"en": "Activation function and gradient-step lab", "ar": "مختبر دالة التنشيط وخطوة التدرّج"},
}


def published_concepts(repo, course_id):
    release = repo.latest_graph_release(course_id)
    if not release:
        return []
    return [{"concept_id": concept.id, "label": to_json(concept.label)} for concept in release.data.graph.concepts]


def approved_labs(repo, course_id):
    """{concept_id: [lab_id, ...]} in registry order; approvals for concepts no longer published are ignored."""
    saved = repo.get_lab_settings(course_id)
    published = {concept["concept_id"] for concept in published_concepts(repo, course_id)}
    enabled = {}
    for approval in (saved.data.approvals if saved else []):
        if approval.conceptId in published:
            enabled.setdefault(approval.conceptId, set()).add(approval.labId)
    return {concept: [lab for lab in LAB_IDS if lab in labs] for concept, labs in enabled.items()}


def lab_settings(account, course_id):
    require_course(account, course_id, review=True)
    repo = RecordRepository()
    approved = approved_labs(repo, course_id)
    return {
        "labs": [{"id": lab, "title": LAB_TITLES[lab]} for lab in LAB_IDS],
        "concepts": [{**concept, "labs": approved.get(concept["concept_id"], [])}
                     for concept in published_concepts(repo, course_id)],
    }


@transaction.atomic
def save_lab_settings(account, course_id, data):
    require_course(account, course_id, review=True)
    repo = RecordRepository()
    repo.lock_catalog()
    published = {concept["concept_id"] for concept in published_concepts(repo, course_id)}
    approvals = []
    for entry in data["approvals"]:
        if entry["concept_id"] not in published:
            raise ValidationError({"approvals": [f"{entry['concept_id']} is not a published concept."]})
        pair = {"conceptId": entry["concept_id"], "labId": entry["lab_id"]}
        if pair not in approvals:
            approvals.append(pair)
    repo.save_lab_settings(course_id, {"approvals": approvals})
    audit(account, "staff.labs_saved", "course", audit_id(course_id))
    return lab_settings(account, course_id)
