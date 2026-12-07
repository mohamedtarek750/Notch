"""Durable teaching continuity, with the existing learner-erasure path extended."""

import uuid
from importlib import import_module

import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models

_POSITION = import_module("apps.learning.migrations.0017_learning_position").ERASURE_WITH_POSITION
ERASURE_WITH_TEACHING = _POSITION.replace(
    "ARRAY['nb_learning_position',", "ARRAY['nb_teaching_session','nb_learning_position',"
)
assert ERASURE_WITH_TEACHING != _POSITION


class Migration(migrations.Migration):
    dependencies = [("learning", "0017_learning_position")]

    operations = [
        migrations.CreateModel(
            name="TeachingSession",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("course_id", models.CharField(max_length=160)),
                ("release_id", models.CharField(max_length=160)),
                ("concept_id", models.CharField(max_length=160)),
                ("objective_id", models.CharField(max_length=160)),
                ("plan", models.JSONField(default=list)),
                ("turns", models.JSONField(default=list)),
                ("canvas", models.JSONField(default=dict)),
                ("focus_index", models.PositiveSmallIntegerField(default=0)),
                ("strategy", models.CharField(default="default", max_length=32)),
                ("pending_job_id", models.UUIDField(blank=True, null=True)),
                ("pending_action", models.CharField(blank=True, default="", max_length=16)),
                ("created_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("updated_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("learner", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="teaching_sessions", to="accounts.learner")),
            ],
            options={
                "db_table": "nb_teaching_session",
                "indexes": [models.Index(fields=["learner", "course_id", "updated_at"], name="nb_teaching_learner_recent")],
                "constraints": [models.UniqueConstraint(fields=["learner", "course_id", "objective_id", "release_id"], name="nb_teaching_one_objective")],
            },
        ),
        migrations.RunSQL(ERASURE_WITH_TEACHING, _POSITION),
    ]
