"""D-LS4: a teaching session lists only the labs the instructor enabled for its own concept."""

import pytest

from apps.core.middleware import tenant_context
from apps.learning.tests.test_learning_page import COURSE, ROOT, TARGET, student  # noqa: F401
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db
TEACHING = ROOT + "teaching"


def approve(*pairs):
    with tenant_context():
        RecordRepository().save_lab_settings(COURSE, {"approvals": [{"conceptId": c, "labId": lab} for c, lab in pairs]})


def test_a_session_lists_only_labs_enabled_for_its_concept(student):  # noqa: F811
    session = student.post(TEACHING, {"objective_id": TARGET, "locale": "en"}, format="json").data["session"]
    assert session["concept_id"] == "T" and session["labs"] == []
    approve(("A", "function-derivative"))
    assert student.get(TEACHING, {"objective_id": TARGET}).data["session"]["labs"] == []
    approve(("T", "activation-gradient"), ("T", "function-derivative"), ("A", "activation-gradient"))
    assert student.get(TEACHING, {"objective_id": TARGET}).data["session"]["labs"] == ["function-derivative", "activation-gradient"]
