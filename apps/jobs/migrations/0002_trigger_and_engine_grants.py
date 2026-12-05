from django.conf import settings
from django.db import migrations

TOUCH = """
CREATE FUNCTION nb_engine_job_touch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF NEW.status IN ('completed', 'failed', 'cancelled') AND NEW.completed_at IS NULL THEN
    NEW.completed_at := now();
  END IF;
  -- D21: tutor_answer jobs hold student question text; purge 24 h after completion.
  IF NEW.kind = 'tutor_answer' AND NEW.completed_at IS NOT NULL AND NEW.retain_until IS NULL THEN
    NEW.retain_until := NEW.completed_at + interval '24 hours';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER nb_engine_job_touch BEFORE INSERT OR UPDATE ON nb_engine_job
  FOR EACH ROW EXECUTE FUNCTION nb_engine_job_touch();
"""
UNTOUCH = "DROP TRIGGER nb_engine_job_touch ON nb_engine_job; DROP FUNCTION nb_engine_job_touch();"


def apply_engine_grants(apps, schema_editor):
    sql = (settings.BASE_DIR / "db" / "sql" / "engine-grants.sql").read_text(encoding="utf-8")
    schema_editor.execute(sql)


class Migration(migrations.Migration):
    dependencies = [("jobs", "0001_initial"), ("core", "0001_reference_schema")]
    operations = [
        migrations.RunSQL(TOUCH, UNTOUCH),
        migrations.RunPython(apply_engine_grants, migrations.RunPython.noop),
    ]
