import uuid

import django.db.models.deletion
import django.utils.timezone
from django.db import migrations, models


ERASURE_WITH_PLAN = """
CREATE OR REPLACE FUNCTION nb_erase_learner(target_learner uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  target_course text;
  table_name text;
BEGIN
  SELECT course_id INTO STRICT target_course FROM nb_learner WHERE learner_id = target_learner;
  PERFORM set_config('notch.erase', '1', true);
  DELETE FROM nb_routing_decision_step WHERE decision_id IN (SELECT id FROM nb_routing_decision WHERE learner_id = target_learner);
  DELETE FROM nb_routing_decision_recommendation WHERE decision_id IN (SELECT id FROM nb_routing_decision WHERE learner_id = target_learner);
  DELETE FROM nb_routing_decision WHERE learner_id = target_learner;
  FOREACH table_name IN ARRAY ARRAY['nb_adaptive_plan_item','nb_review_schedule','nb_exam_plan','nb_diagnosis_episode','nb_mock_result','nb_posttest_result','nb_survey_response'] LOOP
    IF to_regclass('public.' || table_name) IS NOT NULL THEN
      EXECUTE format('DELETE FROM public.%I WHERE learner_id = $1', table_name) USING target_learner;
    END IF;
  END LOOP;
  DELETE FROM nb_mastery_snapshot WHERE learner_id = target_learner;
  DELETE FROM nb_interaction_event WHERE learner_id = target_learner;
  DELETE FROM nb_delivery WHERE learner_id = target_learner;
  DELETE FROM nb_learning_session WHERE learner_id = target_learner;
  INSERT INTO nb_audit_event (id, actor_id, action, entity, entity_id, occurred_at, policy)
    VALUES (gen_random_uuid(), NULL, 'learning.erase', 'course', target_course, date_trunc('day', now(), 'UTC'), NULL);
  PERFORM set_config('notch.erase', '', true);
  RETURN true;
END $$;
COMMENT ON FUNCTION nb_erase_learner(uuid) IS 'The transaction-local guard is a safety net against application bugs, not against a compromised app role.';
"""

ERASURE_WITHOUT_PLAN = """
CREATE OR REPLACE FUNCTION nb_erase_learner(target_learner uuid) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  target_course text;
  table_name text;
BEGIN
  SELECT course_id INTO STRICT target_course FROM nb_learner WHERE learner_id = target_learner;
  PERFORM set_config('notch.erase', '1', true);
  DELETE FROM nb_routing_decision_step WHERE decision_id IN (SELECT id FROM nb_routing_decision WHERE learner_id = target_learner);
  DELETE FROM nb_routing_decision_recommendation WHERE decision_id IN (SELECT id FROM nb_routing_decision WHERE learner_id = target_learner);
  DELETE FROM nb_routing_decision WHERE learner_id = target_learner;
  FOREACH table_name IN ARRAY ARRAY['nb_review_schedule','nb_exam_plan','nb_diagnosis_episode','nb_mock_result','nb_posttest_result','nb_survey_response'] LOOP
    IF to_regclass('public.' || table_name) IS NOT NULL THEN
      EXECUTE format('DELETE FROM public.%I WHERE learner_id = $1', table_name) USING target_learner;
    END IF;
  END LOOP;
  DELETE FROM nb_mastery_snapshot WHERE learner_id = target_learner;
  DELETE FROM nb_interaction_event WHERE learner_id = target_learner;
  DELETE FROM nb_delivery WHERE learner_id = target_learner;
  DELETE FROM nb_learning_session WHERE learner_id = target_learner;
  INSERT INTO nb_audit_event (id, actor_id, action, entity, entity_id, occurred_at, policy)
    VALUES (gen_random_uuid(), NULL, 'learning.erase', 'course', target_course, date_trunc('day', now(), 'UTC'), NULL);
  PERFORM set_config('notch.erase', '', true);
  RETURN true;
END $$;
COMMENT ON FUNCTION nb_erase_learner(uuid) IS 'The transaction-local guard is a safety net against application bugs, not against a compromised app role.';
"""


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0007_preference_onboarding"),
        ("learning", "0014_scope_miss_reason"),
    ]

    operations = [
        migrations.CreateModel(
            name="AdaptivePlanItem",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("course_id", models.CharField(max_length=160)),
                ("release_id", models.CharField(max_length=160)),
                ("objective_id", models.CharField(max_length=160)),
                ("title", models.JSONField()),
                ("reason_code", models.CharField(max_length=80)),
                ("week_start", models.DateField()),
                ("status", models.CharField(
                    choices=[("active", "active"), ("expired", "expired"), ("superseded", "superseded")],
                    default="active", max_length=16,
                )),
                ("created_at", models.DateTimeField(default=django.utils.timezone.now)),
                ("learner", models.ForeignKey(
                    on_delete=django.db.models.deletion.PROTECT,
                    related_name="adaptive_plan_items", to="accounts.learner",
                )),
            ],
            options={"db_table": "nb_adaptive_plan_item"},
        ),
        migrations.AddIndex(
            model_name="adaptiveplanitem",
            index=models.Index(fields=["learner", "week_start"], name="nb_plan_learner_week"),
        ),
        migrations.AddConstraint(
            model_name="adaptiveplanitem",
            constraint=models.CheckConstraint(
                condition=models.Q(status__in=("active", "expired", "superseded")),
                name="nb_plan_status",
            ),
        ),
        migrations.AddConstraint(
            model_name="adaptiveplanitem",
            constraint=models.UniqueConstraint(
                condition=models.Q(status="active"),
                fields=("learner", "course_id"),
                name="nb_plan_one_active_course",
            ),
        ),
        migrations.RunSQL(ERASURE_WITH_PLAN, ERASURE_WITHOUT_PLAN),
    ]
