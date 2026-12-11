"""D-LS4: an instructor enables each developer-built lab per published concept; students see only those."""

import pytest

from apps.accounts.models import AuditEvent
from apps.core.middleware import tenant_context
from apps.reference.records import RecordRepository

from .test_api import client

pytestmark = pytest.mark.django_db
LABS = "/api/v1/courses/C1/labs"


def test_labs_start_disabled_and_list_every_published_concept(actors):
    response = client(actors["instructor"]).get(LABS)
    assert response.status_code == 200
    assert [lab["id"] for lab in response.data["labs"]] == ["function-derivative", "activation-gradient"]
    assert response.data["concepts"] == [{"concept_id": "concept:1", "label": {"ar": "Title", "en": "Title"}, "labs": []}]


def test_instructor_enables_a_lab_for_one_concept_and_it_is_audited(actors):
    body = {"approvals": [{"concept_id": "concept:1", "lab_id": "function-derivative"},
                          {"concept_id": "concept:1", "lab_id": "function-derivative"}]}
    response = client(actors["reviewer"]).put(LABS, body, format="json")
    assert response.status_code == 200
    assert response.data["concepts"][0]["labs"] == ["function-derivative"]
    assert AuditEvent.objects.filter(action="staff.labs_saved").count() == 1
    with tenant_context():
        saved = RecordRepository().get_lab_settings("C1")
    assert [(a.conceptId, a.labId) for a in saved.data.approvals] == [("concept:1", "function-derivative")]
    # Turning it off again stores an empty list.
    assert client(actors["instructor"]).put(LABS, {"approvals": []}, format="json").data["concepts"][0]["labs"] == []


@pytest.mark.parametrize("body", [
    {"approvals": [{"concept_id": "concept:unknown", "lab_id": "function-derivative"}]},
    {"approvals": [{"concept_id": "concept:1", "lab_id": "eval"}]},
    {"approvals": [{"concept_id": "concept:1", "lab_id": "function-derivative", "params": {"code": "x"}}]},
    {"approvals": "function-derivative"},
])
def test_unknown_concepts_labs_or_fields_are_refused_without_writing(actors, body):
    response = client(actors["instructor"]).put(LABS, body, format="json")
    assert response.status_code == 400
    with tenant_context():
        assert RecordRepository().get_lab_settings("C1") is None
    assert not AuditEvent.objects.filter(action="staff.labs_saved").exists()


@pytest.mark.parametrize("role", ["other_instructor", "advisor", "assigned", None])
def test_only_the_course_instructors_see_or_change_labs(actors, role):
    api = client(actors[role]) if role else client()
    assert api.get(LABS).status_code in (401, 403, 404)
    body = {"approvals": [{"concept_id": "concept:1", "lab_id": "activation-gradient"}]}
    assert api.put(LABS, body, format="json").status_code in (401, 403, 404)
    with tenant_context():
        assert RecordRepository().get_lab_settings("C1") is None
