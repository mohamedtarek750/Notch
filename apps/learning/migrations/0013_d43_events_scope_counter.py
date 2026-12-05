from django.db import migrations, models

ANSWER_KEYS = "'context','answer_format','delivery_id','selected_option_id','unknown','difficulty'"
CHECK = """
ALTER TABLE nb_interaction_event DROP CONSTRAINT nb_event_payload_keys;
ALTER TABLE nb_interaction_event ADD CONSTRAINT nb_event_payload_keys CHECK (
  jsonb_typeof(payload) = 'object' AND CASE event_type
    WHEN 'answer_submitted' THEN payload - ARRAY[{answer}] = '{{}}'::jsonb
    WHEN 'hint_requested' THEN payload - ARRAY['delivery_id','hint_level'] = '{{}}'::jsonb
    WHEN 'resource_opened' THEN payload - ARRAY['resource_kind','resource_id'] = '{{}}'::jsonb
    WHEN 'review_rated' THEN payload - ARRAY['rating','selected_option_id'] = '{{}}'::jsonb
    WHEN 'diagnosis_outcome' THEN payload - ARRAY['episode_id','choice','format','helped'] = '{{}}'::jsonb
    {d43}
    ELSE false END
);
"""
D43_ARMS = """WHEN 'prerequisite_warning' THEN payload - ARRAY['target_objective_id','prerequisite_objective_id','warning_level','p_mastery','n_evidence','decision'] = '{}'::jsonb
    WHEN 'explanation_shown' THEN payload - ARRAY['objective_id','style','locale','regenerated'] = '{}'::jsonb"""

# D43(1): two new event types and the optional numeric `p_predicted` on answers.
PAYLOAD_KEYS = CHECK.format(answer=ANSWER_KEYS + ",'p_predicted'", d43=D43_ARMS)
PAYLOAD_KEYS_REVERSE = CHECK.format(answer=ANSWER_KEYS, d43="")

# D43(4): count tutor jobs that end with no_evidence, once per job (on the transition to
# completed), with no learner id and no question text. SECURITY DEFINER: the engine role
# finishes jobs and needs no grant on the counter table.
SCOPE_TRIGGER = """
CREATE FUNCTION nb_count_scope_miss() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO nb_scope_miss_counter (course_id, objective_id, day, count)
  VALUES (NEW.course_id, NULLIF(NEW.payload->>'objective_id', ''), (now() AT TIME ZONE 'UTC')::date, 1)
  ON CONFLICT (course_id, objective_id, day) DO UPDATE SET count = nb_scope_miss_counter.count + 1;
  RETURN NULL;
END $$;
CREATE TRIGGER nb_engine_job_scope_miss_insert AFTER INSERT ON nb_engine_job FOR EACH ROW
  WHEN (NEW.kind = 'tutor_answer' AND NEW.status = 'completed'
        AND NEW.result -> 'refused' ->> 'reason' = 'no_evidence')
  EXECUTE FUNCTION nb_count_scope_miss();
CREATE TRIGGER nb_engine_job_scope_miss_update AFTER UPDATE ON nb_engine_job FOR EACH ROW
  WHEN (NEW.kind = 'tutor_answer' AND NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed'
        AND NEW.result -> 'refused' ->> 'reason' = 'no_evidence')
  EXECUTE FUNCTION nb_count_scope_miss();
"""
SCOPE_TRIGGER_REVERSE = """
DROP TRIGGER nb_engine_job_scope_miss_update ON nb_engine_job;
DROP TRIGGER nb_engine_job_scope_miss_insert ON nb_engine_job;
DROP FUNCTION nb_count_scope_miss();
"""


class Migration(migrations.Migration):

    dependencies = [
        ("learning", "0012_mockresult_readiness_posttestresult_readiness"),
        ("jobs", "0002_trigger_and_engine_grants"),
    ]

    operations = [
        migrations.CreateModel(
            name="ScopeMissCounter",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("course_id", models.TextField()),
                ("objective_id", models.TextField(blank=True, null=True)),
                ("day", models.DateField()),
                ("count", models.PositiveIntegerField(default=0)),
            ],
            options={
                "db_table": "nb_scope_miss_counter",
                "constraints": [models.UniqueConstraint(fields=("course_id", "objective_id", "day"), name="nb_scope_miss_counter_unique", nulls_distinct=False)],
            },
        ),
        migrations.RunSQL(PAYLOAD_KEYS, PAYLOAD_KEYS_REVERSE),
        migrations.RunSQL(SCOPE_TRIGGER, SCOPE_TRIGGER_REVERSE),
    ]
