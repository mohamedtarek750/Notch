from django.db import migrations, models
from django.db.models.functions import Now

QUEUE = """
ALTER TABLE nb_concept_evaluation ENABLE ROW LEVEL SECURITY;
ALTER TABLE nb_concept_evaluation FORCE ROW LEVEL SECURITY;
CREATE POLICY nb_concept_evaluation_tenant ON nb_concept_evaluation
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

CREATE FUNCTION nb_queue_concept_confidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO public.nb_concept_evaluation (tenant_id, course_id, proposal_id, owner_id)
    VALUES (NEW.tenant_id, NEW.course_id, NEW.id, NEW.owner_id)
    ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;

CREATE TRIGGER nb_queue_concept_confidence AFTER INSERT ON records
  FOR EACH ROW WHEN (
    NEW.kind = 'knowledge_proposal'
    AND NEW.data->>'kind' = 'prerequisite-extraction'
    AND NEW.data->>'status' = 'pending'
    AND NEW.data ? 'extracted'
    AND NEW.owner_id IS NOT NULL
  ) EXECUTE FUNCTION nb_queue_concept_confidence();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'notch_engine') THEN
    GRANT SELECT ON nb_concept_evaluation TO notch_engine;
    GRANT INSERT (tenant_id, course_id, proposal_id, owner_id) ON nb_concept_evaluation TO notch_engine;
    GRANT UPDATE (status, results, error_code, updated_at) ON nb_concept_evaluation TO notch_engine;
  END IF;
END $$;
"""

UNQUEUE = """
DROP TRIGGER nb_queue_concept_confidence ON records;
DROP FUNCTION nb_queue_concept_confidence();
DROP POLICY nb_concept_evaluation_tenant ON nb_concept_evaluation;
"""


class Migration(migrations.Migration):
    initial = True
    dependencies = [("jobs", "0002_trigger_and_engine_grants"), ("staff", "0003_auto_approval_threshold")]

    operations = [
        migrations.CreateModel(
            name="ConceptEvaluation",
            fields=[
                ("pk", models.CompositePrimaryKey("tenant_id", "course_id", "proposal_id", blank=True, editable=False, primary_key=True, serialize=False)),
                ("tenant_id", models.TextField()),
                ("course_id", models.TextField()),
                ("proposal_id", models.TextField()),
                ("owner_id", models.TextField()),
                ("status", models.TextField(default="queued", db_default="queued")),
                ("results", models.JSONField(default=dict, db_default={})),
                ("decisions", models.JSONField(default=dict, db_default={})),
                ("published_ids", models.JSONField(default=list, db_default=[])),
                ("error_code", models.TextField(null=True)),
                ("created_at", models.DateTimeField(db_default=Now())),
                ("updated_at", models.DateTimeField(db_default=Now())),
            ],
            options={
                "db_table": "nb_concept_evaluation",
                "base_manager_name": "objects",
                "indexes": [models.Index(fields=["tenant_id", "status", "created_at"], name="nb_concept_score_queue")],
            },
        ),
        migrations.RunSQL(QUEUE, UNQUEUE),
    ]
