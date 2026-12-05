import pytest
from django.test import override_settings

from apps.core.middleware import tenant_context
from apps.reference.models import RefRecord
from apps.reference.records import RecordRepository, RecordValidationError
from apps.reference.schemas import to_json
from apps.reference.tests.test_guards import sql

pytestmark = pytest.mark.django_db


def bil(text):
    return {"ar": text, "en": text}


def test_course_update_and_validation(tenant_ctx):
    repo = RecordRepository()
    repo.create_course("C", {"code": "C", "title": bil("Course"), "engineExtra": {"x": 1}})
    assert repo.get_course("C").data.majorId is None
    raw = to_json(repo.get_course("C").data)
    raw.update(majorId="major:1", prerequisites=["P"], term="First", order=2)
    updated = repo.update_course("C", raw)
    assert updated.data.majorId == "major:1"
    assert updated.data.prerequisites == ["P"]
    assert updated.data.extra == {"engineExtra": {"x": 1}, "term": "First", "order": 2}
    raw.pop("term")
    raw.pop("order")
    raw["majorId"] = None
    assert repo.update_course("C", raw).data.extra == {"engineExtra": {"x": 1}}
    with pytest.raises(RecordValidationError):
        repo.update_course("C", {**raw, "nested": {"eMaIl": "bad"}})
    assert "nested" not in repo.get_course("C").data.extra


def test_update_is_scoped_to_tenant_and_kind(tenant_ctx):
    repo = RecordRepository()
    data = {"code": "C", "title": bil("Course")}
    sql("INSERT INTO tenants(id,name) VALUES (%s,%s)", ["t02b-other", "Other"])
    with override_settings(NOTCH_TENANT_ID="t02b-other"), tenant_context():
        repo.create_course("C", data)
    assert repo.update_course("C", data) is None
    repo.create_objective("D", "course:D", {"objectiveId": "x", "title": bil("X")})
    assert repo.update_course("D", data) is None
    assert RefRecord.objects.get(id="course:D").kind == "objective"
    with override_settings(NOTCH_TENANT_ID="t02b-other"), tenant_context():
        assert repo.get_course("C").data.code == "C"


def test_catalog_reads(tenant_ctx):
    repo = RecordRepository()
    repo.create_faculty("f", {"name": bil("Faculty")})
    repo.create_major("m", {"name": bil("Major"), "facultyId": "f"})
    repo.create_major("m2", {"name": bil("Other"), "facultyId": "other"})
    assert [r.id for r in repo.list_faculties()] == ["f"]
    assert [r.id for r in repo.list_majors("f")] == ["m"]
    assert len(repo.list_majors()) == 2
    sql("INSERT INTO records(tenant_id,id,kind,data) VALUES (current_setting('app.tenant_id'),%s,%s,%s::jsonb)",
        ["layout", "tree_layout", '{"positions":{"a":1}}'])
    assert repo.get_tree_layout("layout") == {"positions": {"a": 1}}
    assert repo.get_tree_layout("f") is None
    assert repo.get_tree_layout("missing") is None


def test_catalog_lock(tenant_ctx):
    RecordRepository().lock_catalog()
    assert sql("SELECT EXISTS (SELECT 1 FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' "
               "AND granted AND objid=hashtext(current_setting('app.tenant_id') || ':academic-catalog')::bigint "
               "& 4294967295)")[0][0]
