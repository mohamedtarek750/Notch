from django.db import migrations

SQL = """
ALTER TABLE nb_interaction_event ADD CONSTRAINT nb_event_payload_keys CHECK (
  jsonb_typeof(payload) = 'object' AND CASE event_type
    WHEN 'answer_submitted' THEN payload - ARRAY['context','answer_format','delivery_id','selected_option_id','unknown','difficulty'] = '{}'::jsonb
    WHEN 'hint_requested' THEN payload - ARRAY['delivery_id','hint_level'] = '{}'::jsonb
    WHEN 'resource_opened' THEN payload - ARRAY['resource_kind','resource_id'] = '{}'::jsonb
    WHEN 'review_rated' THEN payload - ARRAY['rating','selected_option_id'] = '{}'::jsonb
    WHEN 'diagnosis_outcome' THEN payload - ARRAY['episode_id','choice','format','helped'] = '{}'::jsonb
    ELSE false END
);
CREATE FUNCTION nb_block_learning_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'learning data is append-only';
END $$;
CREATE TRIGGER nb_event_append_only BEFORE UPDATE OR DELETE ON nb_interaction_event FOR EACH ROW EXECUTE FUNCTION nb_block_learning_mutation();
CREATE TRIGGER nb_snapshot_append_only BEFORE UPDATE OR DELETE ON nb_mastery_snapshot FOR EACH ROW EXECUTE FUNCTION nb_block_learning_mutation();
CREATE FUNCTION nb_guard_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'deliveries cannot be deleted'; END IF;
  IF (to_jsonb(NEW) - ARRAY['assisted','hints_used']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['assisted','hints_used']) OR (OLD.assisted AND NOT NEW.assisted) OR NEW.hints_used < OLD.hints_used THEN
    RAISE EXCEPTION 'delivery identity is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER nb_delivery_guard BEFORE UPDATE OR DELETE ON nb_delivery FOR EACH ROW EXECUTE FUNCTION nb_guard_delivery();
"""

REVERSE_SQL = """
DROP TRIGGER nb_delivery_guard ON nb_delivery;
DROP FUNCTION nb_guard_delivery();
DROP TRIGGER nb_snapshot_append_only ON nb_mastery_snapshot;
DROP TRIGGER nb_event_append_only ON nb_interaction_event;
DROP FUNCTION nb_block_learning_mutation();
ALTER TABLE nb_interaction_event DROP CONSTRAINT nb_event_payload_keys;
"""


class Migration(migrations.Migration):
    dependencies = [("learning", "0002_interactionevent_routingdecision_routingdecisionstep_and_more")]
    operations = [migrations.RunSQL(SQL, REVERSE_SQL)]
