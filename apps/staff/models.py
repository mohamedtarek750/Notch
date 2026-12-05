import uuid

from django.conf import settings
from django.core.validators import MaxValueValidator
from django.db import models
from django.utils import timezone


class CourseSetting(models.Model):
    course_id = models.CharField(max_length=160, primary_key=True)
    tutor_strictness = models.CharField(
        max_length=32,
        default="hints-then-answer",
        choices=[
            (value, value)
            for value in ("hints-only", "hints-then-answer", "answer-allowed")
        ],
    )
    posttest_open = models.BooleanField(default=False)
    auto_approval_threshold = models.PositiveSmallIntegerField(default=80, validators=[MaxValueValidator(100)])

    class Meta:
        db_table = "nb_course_setting"
        constraints = [
            models.CheckConstraint(condition=models.Q(auto_approval_threshold__lte=100),
                                   name="nb_course_confidence_threshold_range"),
        ]


class AuthoredContent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    course_id = models.CharField(max_length=160, db_index=True)
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        abstract = True


class BilingualContent(AuthoredContent):
    title_ar = models.CharField(max_length=1500)
    title_en = models.CharField(max_length=1500)
    body_ar = models.CharField(max_length=1500)
    body_en = models.CharField(max_length=1500)

    class Meta:
        abstract = True


class Announcement(BilingualContent):
    class Meta:
        db_table = "nb_announcement"


class Intervention(BilingualContent):
    objective_id = models.CharField(max_length=160)

    class Meta:
        db_table = "nb_intervention"


class Override(AuthoredContent):
    student_id = models.CharField(max_length=160)
    objective_id = models.CharField(max_length=160)
    status = models.CharField(
        max_length=16,
        choices=[(value, value) for value in ("developing", "secure", "unassessed")],
    )
    reason = models.CharField(max_length=2000)
    deleted_at = models.DateTimeField(null=True)

    class Meta:
        db_table = "nb_override"


class MaterialOrder(models.Model):
    """D46: lecture position per course, keyed by source_key so revisions keep it."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    course_id = models.CharField(max_length=160)
    source_key = models.CharField(max_length=200)
    lecture_number = models.PositiveSmallIntegerField()
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "nb_material_order"
        constraints = [
            models.UniqueConstraint(
                fields=["course_id", "lecture_number"],
                name="nb_material_order_number_uniq",
            ),
            models.UniqueConstraint(
                fields=["course_id", "source_key"],
                name="nb_material_order_source_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(lecture_number__gte=1, lecture_number__lte=200),
                name="nb_material_order_number_range",
            ),
        ]


class AdvisorNote(AuthoredContent):
    student_id = models.CharField(max_length=160, db_index=True)
    body = models.CharField(max_length=4000)

    class Meta:
        db_table = "nb_advisor_note"
