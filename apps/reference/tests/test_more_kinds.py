import json

import pytest
from django.db import IntegrityError, connection, transaction

from apps.reference.build_jobs import BuildJobRepository, BuildJobStateError
from apps.reference.managers import ReadOnlyError
from apps.reference.models import (
    RefBuildJob,
    RefCourseAccess,
    RefMaterialFingerprint,
    RefRecord,
    RefUser,
)
from apps.reference.records import RecordRepository, RecordValidationError

pytestmark = pytest.mark.django_db


def bil(text):
    return {"ar": f"ar {text}", "en": text}


@pytest.fixture
def repo(tenant_ctx):
    return RecordRepository()


@pytest.fixture
def staff(tenant_ctx):
    RefUser(tenant_id="notch", id="t02-staff", name={"en": "Staff"}).save(force_insert=True)
    RefCourseAccess(tenant_id="notch", user_id="t02-staff", course_id="CT02",
                    access_role="instructor").save(force_insert=True)
    return "t02-staff"


SETTINGS = {
    "kinds": {"choice": 3, "critique": 1, "open": 0, "transfer": 0},
    "difficulty": {"easy": 1, "medium": 2, "hard": 1},
    "perConcept": 3, "styleNotes": "", "exemplars": [],
}


def test_qb_settings_roundtrip_and_update(repo):
    assert repo.get_qb_settings("CT02") is None
    repo.save_qb_settings("CT02", SETTINGS)
    assert repo.get_qb_settings("CT02").data.perConcept == 3
    repo.save_qb_settings("CT02", {**SETTINGS, "perConcept": 5})
    assert repo.get_qb_settings("CT02").data.perConcept == 5
    assert RefRecord.objects.filter(kind="qb_settings", course_id="CT02").count() == 1


@pytest.mark.parametrize("bad", [
    {**SETTINGS, "kinds": {"choice": 3, "critique": 1, "open": 2, "transfer": 0}},  # D18
    {**SETTINGS, "kinds": {"choice": 0, "critique": 0, "open": 0, "transfer": 0}},
    {**SETTINGS, "kinds": {"choice": 11, "critique": 0, "open": 0, "transfer": 0}},
    {**SETTINGS, "perConcept": 6},
    {**SETTINGS, "difficulty": {"easy": 0, "medium": 0, "hard": 0}},
    {**SETTINGS, "exemplars": ["short"]},
])
def test_qb_settings_validation(repo, bad):
    with pytest.raises(RecordValidationError):
        repo.save_qb_settings("CT02", bad)
    assert repo.get_qb_settings("CT02") is None


def engine_row(kind, rid, data, owner=None):
    # The engine writes these rows with its own SQL, never through Django.
    with connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES ('notch',%s,%s,'CT02',%s,%s::jsonb)",
            [rid, kind, owner, json.dumps(data)],
        )


def test_knowledge_proposal_is_read_only_typed(repo, staff):
    engine_row("knowledge_proposal", "p1", {
        "status": "pending", "evidenceIds": ["e1"], "modelId": None, "policyVersion": "1.0.0",
        "preparedBy": "x",
        "graph": {"concepts": [{"id": "a", "label": bil("A"), "aliases": [], "evidenceIds": ["e1"]}],
                  "edges": []},
    }, owner=staff)
    engine_row("knowledge_proposal", "p2", {"status": "approved", "kind": "question-bank",
                                            "item": {"conceptId": "a"}}, owner=staff)
    p = repo.get_knowledge_proposal("CT02", "p1")
    assert p.data.status == "pending" and p.data.graph.concepts[0].id == "a"
    assert [x.id for x in repo.list_knowledge_proposals("CT02", status="approved")] == ["p2"]
    assert not hasattr(repo, "create_knowledge_proposal")


def test_knowledge_proposal_malformed_data_is_reported(repo):
    engine_row("knowledge_proposal", "bad", {"graph": {}})
    with pytest.raises(RecordValidationError):
        repo.get_knowledge_proposal("CT02", "bad")


def test_knowledge_review_create_and_list(repo, staff):
    repo.create_knowledge_review("CT02", "r1", staff,
                                 {"proposalId": "p1", "status": "approved", "previous": {"status": "pending"}, "edited": False})
    repo.create_knowledge_review("CT02", "r2", staff,
                                 {"proposalId": "p2", "status": "rejected", "previous": {}, "edited": True})
    assert [r.id for r in repo.list_knowledge_reviews("CT02", proposal_id="p1")] == ["r1"]
    assert repo.list_knowledge_reviews("CT02")[0].data.status in ("approved", "rejected")
    with pytest.raises(RecordValidationError):
        repo.create_knowledge_review("CT02", "r3", staff, {"proposalId": "p1", "status": "pending"})


def test_material_fingerprint_is_mapped_read_only(tenant_ctx):
    with connection.cursor() as c:
        c.execute("INSERT INTO material_versions(tenant_id,id,course_id,source_key,title,role,hash) "
                  "VALUES ('notch','mvf','CT02','LECTURE-9','L','instructor','hf')")
        c.execute("INSERT INTO material_fingerprints VALUES ('notch','CT02','instructor','file','dg',1,3,3,'mvf')")
    fp = RefMaterialFingerprint.objects.get(course_id="CT02", digest="dg")
    assert (fp.first_page, fp.last_page, fp.version_id) == (1, 3, "mvf")
    with pytest.raises(ReadOnlyError):
        fp.save()
    with pytest.raises(ReadOnlyError):
        RefMaterialFingerprint.objects.all().delete()


DOCS = [{"versionId": "mv1", "sourceKey": "LECTURE-1", "title": "L1", "role": "instructor"}]


def test_enqueue_inserts_queued_job(staff):
    job = BuildJobRepository().enqueue("CT02", staff, "en", "key-1", DOCS)
    row = RefBuildJob.objects.get(course_id="CT02", id=job.id)
    assert row.status == "queued" and row.failures == 0 and row.lease_token is None
    assert job.documents[0].status == "queued" and job.documents[0].versionId == "mv1"
    assert row.documents[0]["status"] == "queued"


def test_enqueue_rejects_bad_input(staff):
    repo = BuildJobRepository()
    with pytest.raises(RecordValidationError):
        repo.enqueue("CT02", staff, "fr", "k", DOCS)
    with pytest.raises(RecordValidationError):
        repo.enqueue("CT02", staff, "en", "k", [])


def test_enqueue_same_inflight_request_key_is_rejected(staff):
    repo = BuildJobRepository()
    repo.enqueue("CT02", staff, "en", "dup", DOCS)
    with pytest.raises(IntegrityError), transaction.atomic():
        repo.enqueue("CT02", staff, "en", "dup", DOCS)


def test_enqueue_requires_course_access(tenant_ctx):
    RefUser(tenant_id="notch", id="t02-nobody", name={}).save(force_insert=True)
    with pytest.raises(IntegrityError), transaction.atomic():
        BuildJobRepository().enqueue("CT02", "t02-nobody", "en", "k", DOCS)


def engine(statement, params):
    with connection.cursor() as cursor:
        cursor.execute(statement, params)


def test_cancel_sets_status_only(staff):
    repo = BuildJobRepository()
    docs = DOCS + [{"versionId": "mv2", "sourceKey": "LECTURE-2", "title": "L2", "role": "instructor"}]
    job = repo.enqueue("CT02", staff, "en", "k2", docs)
    engine("UPDATE km_build_jobs SET failures=2 WHERE id=%s", [job.id])
    cancelled = repo.cancel("CT02", job.id)
    assert cancelled.status == "cancelled"
    assert [d.status for d in cancelled.documents] == ["queued", "queued"]
    row = RefBuildJob.objects.get(id=job.id)
    assert row.status == "cancelled" and row.failures == 2


@pytest.mark.parametrize("status", ["completed", "failed", "cancelled"])
def test_cancel_refuses_finished_jobs(staff, status):
    repo = BuildJobRepository()
    job = repo.enqueue("CT02", staff, "en", "k3", DOCS)
    engine("UPDATE km_build_jobs SET status=%s WHERE id=%s", [status, job.id])
    with pytest.raises(BuildJobStateError):
        repo.cancel("CT02", job.id)
    assert RefBuildJob.objects.get(id=job.id).status == status


def test_cancel_unknown_job(staff):
    with pytest.raises(BuildJobStateError):
        BuildJobRepository().cancel("CT02", "missing")
