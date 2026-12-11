"""Phase 8 (B9): three Learning Studio event types whose payloads hold only ids and fixed choices.

The CHECK keeps every earlier arm (from 0013) and adds one arm per new type; anything else is still rejected.
"""

from django.db import migrations

CHECK = """
ALTER TABLE nb_interaction_event DROP CONSTRAINT nb_event_payload_keys;
ALTER TABLE nb_interaction_event ADD CONSTRAINT nb_event_payload_keys CHECK (
  jsonb_typeof(payload) = 'object' AND CASE event_type
    WHEN 'answer_submitted' THEN payload - ARRAY['context','answer_format','delivery_id','selected_option_id','unknown','difficulty','p_predicted'] = '{{}}'::jsonb
    WHEN 'hint_requested' THEN payload - ARRAY['delivery_id','hint_level'] = '{{}}'::jsonb
    WHEN 'resource_opened' THEN payload - ARRAY['resource_kind','resource_id'] = '{{}}'::jsonb
    WHEN 'review_rated' THEN payload - ARRAY['rating','selected_option_id'] = '{{}}'::jsonb
    WHEN 'diagnosis_outcome' THEN payload - ARRAY['episode_id','choice','format','helped'] = '{{}}'::jsonb
    WHEN 'prerequisite_warning' THEN payload - ARRAY['target_objective_id','prerequisite_objective_id','warning_level','p_mastery','n_evidence','decision'] = '{{}}'::jsonb
    WHEN 'explanation_shown' THEN payload - ARRAY['objective_id','style','locale','regenerated'] = '{{}}'::jsonb
    {studio}
    ELSE false END
);
"""
STUDIO_ARMS = """WHEN 'teaching_checkpoint' THEN payload - ARRAY['teaching_session_id','delivery_id'] = '{}'::jsonb
    WHEN 'lab_interaction' THEN payload - ARRAY['teaching_session_id','lab_id','action'] = '{}'::jsonb
    WHEN 'preference_changed' THEN payload - ARRAY['preference','value'] = '{}'::jsonb"""

PAYLOAD_KEYS = CHECK.format(studio=STUDIO_ARMS)
PAYLOAD_KEYS_REVERSE = CHECK.format(studio="")


class Migration(migrations.Migration):

    dependencies = [("learning", "0023_teaching_detour")]

    operations = [migrations.RunSQL(PAYLOAD_KEYS, PAYLOAD_KEYS_REVERSE)]
