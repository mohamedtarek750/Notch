"""Django side of the engine job table (engine-jobs.md, engine-payloads.md, D21)."""

from datetime import timedelta

import pytest
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.jobs import service as services
from apps.jobs.models import EngineJob

pytestmark = pytest.mark.django_db

PREREQ = {"lecture_source_key": "LECTURE-0123456789AB", "lecture_only_allowed": True, "recheck_published": False}
TUTOR = {"locale": "en", "question": "What is a prior?", "strictness": "hints-then-answer", "course_ids": ["CT07"],
         "mastery_context": [], "preferences": {"presentation": "short"}}
RESULT = {"proposal_id": "p1", "quality": {"extracted": 0, "dropped": []}, "tokens": 7}


def enqueue(key="k1", course="CT07", kind="prerequisite_extract", payload=PREREQ):
    return services.enqueue(kind=kind, course_id=course, requested_by="u1", payload=payload, idempotency_key=key)


def finish(job, status="completed", result=None, **extra):
    EngineJob.objects.filter(pk=job.pk).update(status=status, result=result, **extra)
    job.refresh_from_db()
    return job


def test_enqueue_inserts_a_queued_job():
    job = enqueue()
    job.refresh_from_db()
    assert (job.kind, job.status, job.failures, job.result) == ("prerequisite_extract", "queued", 0, None)
    assert job.payload == PREREQ and job.next_attempt <= timezone.now()


def test_enqueue_validates_the_payload():
    with pytest.raises(services.PayloadInvalid):
        enqueue(payload={**PREREQ, "email": "a@b.c"})
    assert not EngineJob.objects.exists()


def test_same_key_reuses_the_in_flight_job_per_course():
    first = enqueue()
    assert enqueue().pk == first.pk
    assert enqueue(course="OTHER").pk != first.pk
    finish(first)
    assert enqueue().pk != first.pk


def test_database_refuses_two_in_flight_jobs_with_one_key():
    first = enqueue()
    with pytest.raises(IntegrityError), transaction.atomic():
        EngineJob.objects.create(kind=first.kind, course_id="CT07", requested_by="u1", payload=PREREQ,
                                 idempotency_key="k1")


def test_notify_is_sent_after_commit(django_capture_on_commit_callbacks):
    with django_capture_on_commit_callbacks() as callbacks:
        enqueue()
    assert len(callbacks) == 1


def test_result_is_validated_before_use():
    job = finish(enqueue(), result=RESULT)
    assert services.job_result(job) == RESULT
    bad = finish(enqueue(key="k2"), result={**RESULT, "tokens": "many"})
    with pytest.raises(services.ResultInvalid):
        services.job_result(bad)
    assert services.job_result(enqueue(key="k3")) is None  # not finished yet


def test_cancel_only_in_flight_jobs():
    job = enqueue()
    assert services.cancel(job.pk).status == "cancelled"
    with pytest.raises(services.JobConflict):
        services.cancel(job.pk)
    with pytest.raises(EngineJob.DoesNotExist):
        services.cancel("00000000-0000-0000-0000-000000000000")


def test_finishing_sets_completed_at_and_tutor_retention():
    tutor = finish(enqueue(kind="tutor_answer", payload=TUTOR),
                   result={"citations": [], "refused": {"reason": "no_evidence"}, "tokens": 0})
    assert tutor.completed_at is not None
    assert tutor.retain_until == tutor.completed_at + timedelta(hours=24)
    other = finish(enqueue(key="k2"), status="failed", error_code="evidence_missing")
    assert other.completed_at is not None and other.retain_until is None


def test_purge_blanks_expired_tutor_jobs_only():
    expired = finish(enqueue(kind="tutor_answer", payload=TUTOR, key="t1"),
                     result={"citations": [], "refused": {"reason": "no_evidence"}, "tokens": 4}, tokens=4)
    EngineJob.objects.filter(pk=expired.pk).update(retain_until=timezone.now() - timedelta(minutes=1))
    fresh = finish(enqueue(kind="tutor_answer", payload=TUTOR, key="t2"),
                   result={"citations": [], "refused": {"reason": "no_evidence"}, "tokens": 1}, tokens=1)
    other = finish(enqueue(key="p1"), result=RESULT)
    EngineJob.objects.filter(pk=other.pk).update(retain_until=timezone.now() - timedelta(days=1))
    assert services.purge_expired() == 1
    for job in (expired, fresh, other):
        job.refresh_from_db()
    assert (expired.payload, expired.result, expired.tokens) == ({}, {}, 4)
    assert expired.status == "completed" and expired.kind == "tutor_answer"
    from django.conf import settings

    assert fresh.payload == {**TUTOR, "authorization_tenant": settings.NOTCH_TENANT_ID,
                             "consent_version": settings.CONSENT_VERSION}
    assert other.payload == PREREQ
    assert services.purge_expired() == 0


def test_wait_returns_the_finished_job_or_times_out():
    job = finish(enqueue(), result=RESULT)
    assert services.wait_for_job(job.pk, timeout=0.5).status == "completed"
    queued = enqueue(key="k2")
    started = timezone.now()
    assert services.wait_for_job(queued.pk, timeout=0.3).status == "queued"
    assert (timezone.now() - started).total_seconds() < 5
