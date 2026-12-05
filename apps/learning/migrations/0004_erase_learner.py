from django.db import migrations

SQL = """
CREATE OR REPLACE FUNCTION nb_block_learning_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('notch.erase', true) = '1' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'learning data is append-only';
END $$;
CREATE OR REPLACE FUNCTION nb_guard_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('notch.erase', true) = '1' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'deliveries cannot be deleted';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['assisted','hints_used']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['assisted','hints_used']) OR (OLD.assisted AND NOT NEW.assisted) OR NEW.hints_used < OLD.hints_used OR (NEW.hints_used > 0 AND NOT NEW.assisted) THEN
    RAISE EXCEPTION 'delivery identity is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION nb_erase_learner(target_learner uuid) RETURNS boolean LANGUAGE plpgsql AS $$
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

REVERSE_SQL = """
DROP FUNCTION nb_erase_learner(uuid);
CREATE OR REPLACE FUNCTION nb_block_learning_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'learning data is append-only'; END $$;
CREATE OR REPLACE FUNCTION nb_guard_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'deliveries cannot be deleted'; END IF;
  IF (to_jsonb(NEW) - ARRAY['assisted','hints_used']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['assisted','hints_used']) OR (OLD.assisted AND NOT NEW.assisted) OR NEW.hints_used < OLD.hints_used THEN RAISE EXCEPTION 'delivery identity is immutable'; END IF;
  RETURN NEW;
END $$;
"""


class Migration(migrations.Migration):
    dependencies = [("learning", "0003_integrity_guards"), ("accounts", "0006_loginfailureguard_auditevent_policy_and_more")]
    operations = [migrations.RunSQL(SQL, REVERSE_SQL)]

