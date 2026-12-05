"""Official academic records that name a student. Admin-written, append-only, tenant-isolated (RLS).

They cannot live in `records` (D23 refuses learner identifiers there). Each change is a new row:
the newest assignment is the student's curriculum, and the newest record for a course code is
its academic status. Publishing a new curriculum version never touches these rows.
Rows are official academic records, not consent-based learning data, so learner-data erasure
(D20/D14) does not remove them; an account that has them cannot be deleted (PROTECT).
"""

import uuid

from django.db import models
from django.utils import timezone

from apps.accounts.models import Account

ACADEMIC_STATUSES = ("completed", "failed", "withdrawn")


class AppendOnlyRows(models.QuerySet):
    def update(self, **kwargs):
        raise TypeError("Academic records are append-only.")

    def delete(self):
        raise TypeError("Academic records are append-only.")

    def bulk_update(self, *args, **kwargs):
        raise TypeError("Academic records are append-only.")


class CurriculumAssignment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant_id = models.TextField()
    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="curriculum_assignments")
    major_id = models.CharField(max_length=160)
    version = models.PositiveIntegerField()
    assigned_at = models.DateTimeField(default=timezone.now)
    assigned_by = models.ForeignKey(Account, null=True, on_delete=models.PROTECT, related_name="+")

    objects = AppendOnlyRows.as_manager()

    class Meta:
        db_table = "nb_curriculum_assignment"
        indexes = [models.Index(fields=["tenant_id", "account", "assigned_at"], name="nb_curriculum_assignment_now")]


class AcademicRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    tenant_id = models.TextField()
    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="academic_records")
    course_code = models.CharField(max_length=20)
    term = models.CharField(max_length=60)
    status = models.CharField(max_length=16, choices=[(s, s) for s in ACADEMIC_STATUSES])
    recorded_at = models.DateTimeField(default=timezone.now)
    recorded_by = models.ForeignKey(Account, null=True, on_delete=models.PROTECT, related_name="+")

    objects = AppendOnlyRows.as_manager()

    class Meta:
        db_table = "nb_academic_record"
        indexes = [models.Index(fields=["tenant_id", "account", "course_code"], name="nb_academic_record_course")]
