"""End to end (T-07 done criteria): Django enqueues, the engine process (fake model, engine
role) completes the job, Django reads and validates the result."""

import json

import pytest
from django.db import connection

from apps.core.middleware import tenant_context
from apps.jobs import service as services
from apps.reference.models import RefCourseAccess, RefMembership, RefRecord, RefUser

from .conftest import run_engine_once

pytestmark = pytest.mark.django_db(transaction=True)

COURSE = "CT07"
INSTRUCTOR = "t07-instructor"
LECTURE = "LECTURE-07070707070A"
PAGES = [
    "Naive Bayes applies Bayes theorem with an independence assumption between features.",
    "A prior probability is combined with the likelihood to obtain the posterior.",
]
CLEANUP = ["km_build_jobs", "records", "evidence_chunks", "material_versions"]


@pytest.fixture
def course():
    with tenant_context():
        RefUser(tenant_id="notch", id=INSTRUCTOR, name={"ar": "م", "en": "I"}).save(force_insert=True)
        RefMembership(tenant_id="notch", user_id=INSTRUCTOR, role="instructor", active=True).save(force_insert=True)
        RefCourseAccess(tenant_id="notch", user_id=INSTRUCTOR, course_id=COURSE, access_role="instructor",
                        active=True).save(force_insert=True)
        with connection.cursor() as c:
            c.execute(
                "INSERT INTO material_versions (tenant_id, id, course_id, source_key, title, role, hash, rights, status) "
                "VALUES ('notch', 'mv-t07', %s, %s, 'Lecture 7', 'instructor', 'h-t07', %s, 'approved')",
                [COURSE, LECTURE, json.dumps({"sendToModel": True, "displayExcerpt": True})],
            )
            for page, text in enumerate(PAGES, start=1):
                c.execute(
                    "INSERT INTO evidence_chunks (tenant_id, id, version_id, course_id, page, text_content, status) "
                    "VALUES ('notch', %s, 'mv-t07', %s, %s, %s, 'approved')",
                    [f"ev-t07-{page}", COURSE, page, text],
                )
    yield
    with tenant_context(), connection.cursor() as c:
        for table in CLEANUP:
            c.execute(f"DELETE FROM {table} WHERE tenant_id = 'notch' AND course_id = %s", [COURSE])
        c.execute("DELETE FROM model_traces WHERE tenant_id = 'notch' AND user_id = %s", [INSTRUCTOR])
        RefCourseAccess.objects.filter(user_id=INSTRUCTOR).delete()
        RefMembership.objects.filter(user_id=INSTRUCTOR).delete()
        RefUser.objects.filter(id=INSTRUCTOR).delete()


def enqueue(kind, payload, key="k1"):
    return services.enqueue(kind=kind, course_id=COURSE, requested_by=INSTRUCTOR, payload=payload,
                            idempotency_key=key)


def test_prerequisite_extract_completes_and_django_reads_the_result(course):
    job = enqueue("prerequisite_extract",
                  {"lecture_source_key": LECTURE, "lecture_only_allowed": True, "recheck_published": False})
    run_engine_once()
    job.refresh_from_db()
    assert (job.status, job.error_code, job.lease_token) == ("completed", None, None), job.error_message
    result = services.job_result(job)
    assert result["quality"]["dropped"] == [{"reason": "uncited_concept"}]
    assert result["tokens"] == job.tokens > 0
    with tenant_context():
        proposal = RefRecord.objects.get(id=result["proposal_id"])
        assert (proposal.kind, proposal.course_id, proposal.data["status"]) == ("knowledge_proposal", COURSE, "pending")
        assert proposal.data["modelId"].startswith("fake-")
        assert not RefRecord.objects.filter(course_id=COURSE, kind="extraction_job").exists()


def test_build_request_creates_then_reuses_the_build_job(course):
    payload = {"action": "create", "document_ids": ["mv-t07"], "locale": "en"}
    first = enqueue("build_request", payload)
    run_engine_once()  # also drains the new km_build_jobs row with the fake model
    first.refresh_from_db()
    assert first.status == "completed", first.error_message
    created = services.job_result(first)
    assert created["reused"] is False
    second = enqueue("build_request", payload, key="k2")
    run_engine_once()
    second.refresh_from_db()
    assert services.job_result(second) == {"build_job_id": created["build_job_id"], "reused": True}
    with tenant_context(), connection.cursor() as c:
        c.execute("SELECT status, documents FROM km_build_jobs WHERE id = %s", [created["build_job_id"]])
        status, documents = c.fetchone()
    assert status == "completed" and json.loads(documents)[0]["proposalId"]


def test_failure_is_reported_with_a_contract_code(course):
    job = enqueue("prerequisite_extract",
                  {"lecture_source_key": "LECTURE-000000000000", "lecture_only_allowed": True,
                   "recheck_published": False})
    run_engine_once()
    job.refresh_from_db()
    assert (job.status, job.error_code, job.result) == ("failed", "evidence_missing", None)


def test_cancelled_job_is_not_processed(course):
    job = enqueue("prerequisite_extract",
                  {"lecture_source_key": LECTURE, "lecture_only_allowed": True, "recheck_published": False})
    services.cancel(job.pk)
    run_engine_once()
    job.refresh_from_db()
    assert (job.status, job.result) == ("cancelled", None)


def test_enqueue_wakes_a_listening_engine(course, engine_conn):
    engine_conn.execute("LISTEN engine_jobs")
    job = enqueue("slide_ocr", {"material_version_id": "mv-t07"})
    notes = list(engine_conn.notifies(timeout=5, stop_after=1))
    assert [n.payload for n in notes] == [str(job.pk)]
