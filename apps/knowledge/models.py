from django.db import models
from django.db.models.functions import Now

from apps.reference.managers import TenantManager


class ConceptEvaluation(models.Model):
    """Confidence scoring and publication decisions for one immutable extraction revision."""

    pk = models.CompositePrimaryKey("tenant_id", "course_id", "proposal_id")
    tenant_id = models.TextField()
    course_id = models.TextField()
    proposal_id = models.TextField()
    owner_id = models.TextField()
    status = models.TextField(default="queued", db_default="queued")
    results = models.JSONField(default=dict, db_default={})
    decisions = models.JSONField(default=dict, db_default={})
    published_ids = models.JSONField(default=list, db_default=[])
    classifications = models.JSONField(default=dict, db_default={})
    attempt_number = models.PositiveSmallIntegerField(default=0, db_default=0)
    next_attempt = models.DateTimeField(db_default=Now())
    error_code = models.TextField(null=True)
    created_at = models.DateTimeField(db_default=Now())
    updated_at = models.DateTimeField(db_default=Now())

    objects = TenantManager()

    class Meta:
        db_table = "nb_concept_evaluation"
        base_manager_name = "objects"
        indexes = [models.Index(fields=["tenant_id", "status", "created_at"], name="nb_concept_score_queue")]


class ConceptHistory(models.Model):
    tenant_id = models.TextField()
    course_id = models.TextField()
    proposal_id = models.TextField()
    concept_id = models.TextField()
    kind = models.TextField()
    detail = models.JSONField()
    occurred_at = models.DateTimeField(db_default=Now())

    objects = TenantManager()

    class Meta:
        db_table = "nb_concept_history"
        indexes = [
            models.Index(fields=["tenant_id", "course_id", "proposal_id", "concept_id"],
                         name="nb_concept_history_revision"),
        ]


class PublicationWork(models.Model):
    tenant_id = models.TextField()
    course_id = models.TextField()
    kind = models.CharField(max_length=5)
    next_attempt = models.DateTimeField(db_default=Now())
    failures = models.PositiveSmallIntegerField(default=0, db_default=0)
    generation = models.PositiveBigIntegerField(default=0, db_default=0)
    error = models.TextField(blank=True, db_default="")
    source_at = models.DateTimeField(null=True)

    objects = TenantManager()

    class Meta:
        db_table = "nb_publication_work"
        constraints = [
            models.UniqueConstraint(fields=["tenant_id", "course_id", "kind"], name="nb_publication_course_work"),
        ]
