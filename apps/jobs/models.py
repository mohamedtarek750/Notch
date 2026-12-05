import uuid

from django.db import models
from django.db.models.functions import Now

from .schema import KINDS

STATUSES = ("queued", "processing", "completed", "failed", "cancelled")
IN_FLIGHT = ("queued", "processing")
TERMINAL = ("completed", "failed", "cancelled")


class EngineJob(models.Model):
    """`nb_engine_job` (engine-jobs.md). Django inserts `queued` jobs and sets `cancelled`;
    the engine role claims them and writes the processing columns only (db/sql/engine-grants.sql).
    A trigger keeps updated_at, completed_at and the tutor_answer retain_until (D21)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.TextField(choices=[(k, k) for k in KINDS])
    course_id = models.TextField()
    requested_by = models.TextField()
    payload = models.JSONField()
    status = models.TextField(choices=[(s, s) for s in STATUSES], default="queued", db_default="queued")
    lease_token = models.TextField(null=True, blank=True)
    lease_until = models.DateTimeField(null=True, blank=True)
    next_attempt = models.DateTimeField(db_default=Now())
    failures = models.IntegerField(default=0, db_default=0)
    result = models.JSONField(null=True, blank=True)
    error_code = models.TextField(null=True, blank=True)
    error_message = models.TextField(null=True, blank=True)
    tokens = models.IntegerField(null=True, blank=True)
    idempotency_key = models.TextField()
    retain_until = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(db_default=Now())
    updated_at = models.DateTimeField(db_default=Now())
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "nb_engine_job"
        constraints = [
            models.CheckConstraint(condition=models.Q(kind__in=KINDS), name="nb_engine_job_kind"),
            models.CheckConstraint(condition=models.Q(status__in=STATUSES), name="nb_engine_job_status"),
            models.UniqueConstraint(
                fields=["course_id", "idempotency_key"],
                condition=models.Q(status__in=IN_FLIGHT),
                name="nb_engine_job_in_flight_key",
            ),
        ]
        indexes = [
            models.Index(fields=["next_attempt", "created_at"], condition=models.Q(status__in=IN_FLIGHT),
                         name="nb_engine_job_ready"),
            models.Index(fields=["retain_until"], condition=models.Q(kind="tutor_answer"),
                         name="nb_engine_job_retention"),
        ]
