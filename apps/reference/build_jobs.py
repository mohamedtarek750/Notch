"""BuildJobRepository: Django's half of km_build_jobs (engine-jobs.md).

Django inserts `queued` jobs and sets `cancelled`; the engine claims, processes, completes
and fails them. Call inside `apps.core.middleware.tenant_context()`.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from django.db import connection
from django.utils import timezone

from .managers import repository_insert, require_tenant_id
from .models import RefBuildJob
from .schemas import BUILD_LOCALES, BuildDocument, RecordValidationError, build, to_json

__all__ = ["BuildJobRepository", "BuildJobStateError", "BuildJobView"]


class BuildJobStateError(RuntimeError):
    """The job does not exist or is not in a state that allows the action."""


@dataclass
class BuildJobView:
    id: str
    course_id: str
    status: str
    documents: list[BuildDocument]
    created_at: datetime | None = None


class BuildJobRepository:
    def _view(self, row: RefBuildJob) -> BuildJobView:
        documents = [build(BuildDocument, d) for d in row.documents]
        return BuildJobView(row.id, row.course_id, row.status, documents, row.created_at)

    def _lock_course(self, course_id):
        with connection.cursor() as cursor:
            # Same two-key lock the engine takes before claiming a job of this course.
            cursor.execute("SELECT pg_advisory_xact_lock(hashtext(%s), hashtext(%s))", [require_tenant_id(), course_id])

    def enqueue(self, course_id, owner_id, locale, request_key, documents) -> BuildJobView:
        if locale not in BUILD_LOCALES:
            raise RecordValidationError(f"locale: must be one of {BUILD_LOCALES}")
        if not documents:
            raise RecordValidationError("documents: at least one document is required")
        docs = [build(BuildDocument, {**d, "status": "queued", "completedSteps": 0}) for d in documents]
        self._lock_course(course_id)
        now = timezone.now()
        row = RefBuildJob(
            tenant_id=require_tenant_id(),
            id=str(uuid.uuid4()),
            course_id=course_id,
            owner_id=owner_id,
            locale=locale,
            status="queued",
            request_key=request_key,
            documents=[to_json(d) for d in docs],
            created_at=now,
            updated_at=now,
        )
        with repository_insert("km_build_jobs"):
            row.save(force_insert=True)
        return self._view(row)

    def cancel(self, course_id, job_id) -> BuildJobView:
        self._lock_course(course_id)
        row = RefBuildJob.objects.select_for_update().filter(course_id=course_id, id=job_id).first()
        if row is None:
            raise BuildJobStateError("job not found")
        # The row is locked: the status guard below cannot race with another Django cancel.
        cancelled = (
            RefBuildJob.objects.filter(course_id=course_id, id=job_id, status__in=("queued", "processing"))
            .update(status="cancelled")
        )
        if not cancelled:
            raise BuildJobStateError(f"a {row.status} job cannot be cancelled")
        return self._view(RefBuildJob.objects.get(course_id=course_id, id=job_id))
