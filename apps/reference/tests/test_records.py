import pytest
from django.db import IntegrityError, connection, transaction

from apps.reference.managers import TenantContextError
from apps.reference.models import (
    RefKmCitation,
    RefKmEdge,
    RefKmIdentity,
    RefKmMembership,
    RefRecord,
)
from apps.reference.records import RecordRepository, RecordValidationError

pytestmark = pytest.mark.django_db


def bil(text):
    return {"ar": f"ar {text}", "en": text}


def concept(cid, evidence=("ev-1",)):
    return {"id": cid, "label": bil(cid), "aliases": [], "evidenceIds": list(evidence)}


def edge(a, b, kind="prerequisite"):
    return {"from": a, "to": b, "type": kind, "evidenceIds": ["ev-1"], "reason": bil("why")}


def release(concepts, edges):
    return {
        "graph": {"concepts": concepts, "edges": edges},
        "publishedBy": "u1",
        "publishedAt": "2026-01-01T00:00:00Z",
        "proposalIds": [],
        "fixture": False,
    }


@pytest.fixture
def repo(tenant_ctx):
    return RecordRepository()


def test_manager_refuses_outside_tenant_context():
    with pytest.raises(TenantContextError):
        list(RefRecord.objects.all())


def test_manager_allows_inside_tenant_context(tenant_ctx):
    assert RefRecord.objects.filter(kind="no-such-kind").count() == 0


def test_faculty_major_course_roundtrip(repo):
    repo.create_faculty("faculty:t02", {"name": bil("Engineering")})
    repo.create_major("major:t02", {"name": bil("CS"), "facultyId": "faculty:t02"})
    repo.create_course("CT02", {"code": "CET351", "title": bil("Machine Learning"),
                                "majorId": "major:t02", "openEnrollment": True})
    course = repo.get_course("CT02")
    assert course.data.code == "CET351"
    assert course.data.title.en == "Machine Learning"
    assert [c.course_id for c in repo.list_courses(major_id="major:t02")] == ["CT02"]
    assert repo.get_faculty("faculty:t02").data.name.ar == "ar Engineering"
    assert repo.get_major("major:t02").data.facultyId == "faculty:t02"


def test_course_without_title_is_rejected(repo):
    with pytest.raises(RecordValidationError):
        repo.create_course("CBAD", {"code": "X", "majorId": "m"})
    assert not RefRecord.objects.filter(course_id="CBAD").exists()


def test_generated_scope_is_course_or_empty(repo):
    repo.create_faculty("faculty:s", {"name": bil("F")})
    assert RefRecord.objects.get(id="faculty:s", scope="").course_id is None


def test_objective_and_item_with_course_scoped_ids(repo):
    repo.create_objective("CT02", "objective:c:x", {"objectiveId": "c:x", "conceptId": "x",
                                                    "title": bil("X"), "fixture": False})
    repo.create_objective("CT03", "objective:c:x", {"objectiveId": "c:x", "conceptId": "x",
                                                    "title": bil("X"), "fixture": False})
    item = {
        "kind": "choice", "difficulty": "easy", "stem": bil("q"),
        "options": [{"id": "a", "label": bil("A")}, {"id": "b", "label": bil("B")}],
        "key": "a", "feedback": bil("f"), "rubric": bil("r"), "hints": [],
        "evidenceIds": ["ev-1"], "objectiveId": "c:x", "conceptId": "x",
        "approved": True, "protected": False, "version": 1, "familyId": "family-1",
        "status": "published",
    }
    repo.create_item("CT02", "item-1", item)
    assert [o.id for o in repo.list_objectives("CT03")] == ["objective:c:x"]
    assert repo.get_item("CT02", "item-1").data.familyId == "family-1"
    assert repo.list_items("CT03") == []


def test_open_item_kind_rejected_by_d18(repo):
    with pytest.raises(RecordValidationError):
        repo.create_item("CT02", "item-open", {
            "kind": "open", "difficulty": "easy", "stem": bil("q"), "options": [],
            "key": "", "feedback": bil("f"), "rubric": bil("r"), "hints": [],
            "evidenceIds": ["e"], "objectiveId": "c:x", "conceptId": "x",
        })


def test_graph_release_fires_trigger_and_indexes_km(repo):
    with connection.cursor() as c:
        c.execute("INSERT INTO material_versions(tenant_id,id,course_id,source_key,title,role,hash) "
                  "VALUES (current_setting('app.tenant_id'),'mv1','CT02','LECTURE-1','L1','instructor','h1')")
        c.execute("INSERT INTO evidence_chunks(tenant_id,id,version_id,course_id,text_content) "
                  "VALUES (current_setting('app.tenant_id'),'ev-1','mv1','CT02','text')")
    repo.create_graph_release("CT02", "rel-1", release(
        [concept("a"), concept("b")], [edge("a", "b")]))
    assert RefKmIdentity.objects.filter(id__in=["a", "b"]).count() == 2
    assert sorted(RefKmMembership.objects.filter(course_id="CT02").values_list("concept_id", flat=True)) == ["a", "b"]
    assert RefKmEdge.objects.filter(course_id="CT02", source="a", target="b", kind="prerequisite").exists()
    assert RefKmCitation.objects.filter(course_id="CT02", evidence_id="ev-1").count() == 2
    assert repo.latest_graph_release("CT02").id == "rel-1"


def test_prerequisite_cycle_is_rejected_by_database(repo):
    with pytest.raises(IntegrityError) as caught, transaction.atomic():
        repo.create_graph_release("CT02", "rel-cyc", release(
            [concept("a"), concept("b")], [edge("a", "b"), edge("b", "a")]))
    assert caught.value.__cause__.diag.constraint_name == "km_prerequisite_acyclic"
    assert repo.latest_graph_release("CT02") is None


def test_second_release_is_strictly_later_and_replaces_index(repo):
    repo.create_graph_release("CT02", "rel-1", release([concept("a"), concept("b")], [edge("a", "b")]))
    repo.create_graph_release("CT02", "rel-2", release([concept("a"), concept("c")], []))
    assert repo.latest_graph_release("CT02").id == "rel-2"
    assert sorted(RefKmMembership.objects.filter(course_id="CT02").values_list("concept_id", flat=True)) == ["a", "c"]


def test_graph_with_unknown_edge_type_or_dangling_ref_rejected(repo):
    with pytest.raises(RecordValidationError):
        repo.create_graph_release("CT02", "r", release([concept("a")], [edge("a", "a2", "bogus")]))
    with pytest.raises(RecordValidationError):
        repo.create_graph_release("CT02", "r", release([concept("a")], [edge("a", "zzz")]))


def test_km_models_are_read_only(repo):
    with pytest.raises(NotImplementedError):
        RefKmEdge(tenant_id="notch", course_id="c", source="a", target="b", kind="prerequisite", evidence=[]).save()


def test_record_model_is_insert_only(repo):
    repo.create_faculty("faculty:io", {"name": bil("F")})
    row = RefRecord.objects.get(id="faculty:io")
    with pytest.raises(NotImplementedError):
        row.save()
    with pytest.raises(NotImplementedError):
        row.delete()
