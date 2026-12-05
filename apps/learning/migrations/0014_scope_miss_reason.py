from django.db import migrations, models

# D44(5): count both tutor refusals the course evidence explains, each under its own reason.
# Rows written before this migration were all no_evidence (0013 counted nothing else).
COUNT_BOTH = """
CREATE OR REPLACE FUNCTION nb_count_scope_miss() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO nb_scope_miss_counter (course_id, objective_id, day, reason, count)
  VALUES (NEW.course_id, NULLIF(NEW.payload->>'objective_id', ''), (now() AT TIME ZONE 'UTC')::date,
          NEW.result -> 'refused' ->> 'reason', 1)
  ON CONFLICT (course_id, objective_id, day, reason) DO UPDATE SET count = nb_scope_miss_counter.count + 1;
  RETURN NULL;
END $$;
DROP TRIGGER nb_engine_job_scope_miss_insert ON nb_engine_job;
DROP TRIGGER nb_engine_job_scope_miss_update ON nb_engine_job;
CREATE TRIGGER nb_engine_job_scope_miss_insert AFTER INSERT ON nb_engine_job FOR EACH ROW
  WHEN (NEW.kind = 'tutor_answer' AND NEW.status = 'completed'
        AND NEW.result -> 'refused' ->> 'reason' IN ('no_evidence', 'out_of_scope'))
  EXECUTE FUNCTION nb_count_scope_miss();
CREATE TRIGGER nb_engine_job_scope_miss_update AFTER UPDATE ON nb_engine_job FOR EACH ROW
  WHEN (NEW.kind = 'tutor_answer' AND NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed'
        AND NEW.result -> 'refused' ->> 'reason' IN ('no_evidence', 'out_of_scope'))
  EXECUTE FUNCTION nb_count_scope_miss();
"""

COUNT_NO_EVIDENCE = """
CREATE OR REPLACE FUNCTION nb_count_scope_miss() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO nb_scope_miss_counter (course_id, objective_id, day, count)
  VALUES (NEW.course_id, NULLIF(NEW.payload->>'objective_id', ''), (now() AT TIME ZONE 'UTC')::date, 1)
  ON CONFLICT (course_id, objective_id, day) DO UPDATE SET count = nb_scope_miss_counter.count + 1;
  RETURN NULL;
END $$;
DROP TRIGGER nb_engine_job_scope_miss_insert ON nb_engine_job;
DROP TRIGGER nb_engine_job_scope_miss_update ON nb_engine_job;
CREATE TRIGGER nb_engine_job_scope_miss_insert AFTER INSERT ON nb_engine_job FOR EACH ROW
  WHEN (NEW.kind = 'tutor_answer' AND NEW.status = 'completed'
        AND NEW.result -> 'refused' ->> 'reason' = 'no_evidence')
  EXECUTE FUNCTION nb_count_scope_miss();
CREATE TRIGGER nb_engine_job_scope_miss_update AFTER UPDATE ON nb_engine_job FOR EACH ROW
  WHEN (NEW.kind = 'tutor_answer' AND NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed'
        AND NEW.result -> 'refused' ->> 'reason' = 'no_evidence')
  EXECUTE FUNCTION nb_count_scope_miss();
"""


class Migration(migrations.Migration):

    dependencies = [("learning", "0013_d43_events_scope_counter")]

    operations = [
        migrations.RemoveConstraint(model_name="scopemisscounter", name="nb_scope_miss_counter_unique"),
        migrations.AddField(
            model_name="scopemisscounter",
            name="reason",
            field=models.TextField(choices=[("no_evidence", "no_evidence"), ("out_of_scope", "out_of_scope")], default="no_evidence"),
            preserve_default=False,
        ),
        migrations.AddConstraint(
            model_name="scopemisscounter",
            constraint=models.UniqueConstraint(fields=("course_id", "objective_id", "day", "reason"), name="nb_scope_miss_counter_unique", nulls_distinct=False),
        ),
        migrations.AddConstraint(
            model_name="scopemisscounter",
            constraint=models.CheckConstraint(condition=models.Q(reason__in=["no_evidence", "out_of_scope"]), name="nb_scope_miss_counter_reason"),
        ),
        migrations.RunSQL(COUNT_BOTH, COUNT_NO_EVIDENCE),
    ]
