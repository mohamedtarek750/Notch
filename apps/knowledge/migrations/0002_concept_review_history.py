from django.db import migrations, models
from django.db.models.functions import Now

HISTORY = """
ALTER TABLE public.nb_concept_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nb_concept_history FORCE ROW LEVEL SECURITY;
CREATE POLICY nb_concept_history_tenant ON public.nb_concept_history
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

CREATE FUNCTION public.nb_refuse_concept_history_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Concept history is append-only';
END $$;
CREATE TRIGGER nb_concept_history_append_only
  BEFORE UPDATE OR DELETE ON public.nb_concept_history
  FOR EACH STATEMENT EXECUTE FUNCTION public.nb_refuse_concept_history_mutation();

CREATE FUNCTION public.nb_classify_concept_results() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  minimum integer;
  entry record;
  applied jsonb;
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM current_setting('app.tenant_id', true) THEN
    RAISE EXCEPTION 'Concept evaluation tenant mismatch';
  END IF;
  IF NEW.results IS DISTINCT FROM OLD.results THEN
    -- This is the same transaction lock used by the course threshold writer.
    PERFORM pg_advisory_xact_lock(hashtext(NEW.tenant_id || ':' || NEW.course_id || ':auto-threshold'));
    SELECT auto_approval_threshold INTO minimum
      FROM public.nb_course_setting WHERE course_id = NEW.course_id;
    minimum := coalesce(minimum, 80);
    FOR entry IN SELECT key, value FROM jsonb_each(NEW.results) LOOP
      IF OLD.results->entry.key IS NOT DISTINCT FROM entry.value THEN CONTINUE; END IF;
      applied := NEW.classifications->entry.key;
      IF applied IS NULL AND jsonb_typeof(entry.value->'score') = 'number'
         AND (entry.value->>'score') ~ '^(100|[0-9]{1,2})$' THEN
        applied := jsonb_build_object('threshold', minimum, 'requires_review',
                                      (entry.value->>'score')::integer < minimum);
        NEW.classifications := NEW.classifications || jsonb_build_object(entry.key, applied);
      END IF;
      INSERT INTO public.nb_concept_history(tenant_id, course_id, proposal_id, concept_id, kind, detail)
      VALUES (NEW.tenant_id, NEW.course_id, NEW.proposal_id, entry.key, 'evaluation',
        jsonb_build_object('score', entry.value->'score', 'error', entry.value->'error',
          'threshold', applied->'threshold', 'attempt', NEW.attempt_number,
          'provider', entry.value->'provider', 'model', entry.value->'model',
          'model_version', entry.value->'model_version', 'rubric', entry.value->'rubric',
          'evidence_ids', entry.value->'evidence_ids', 'retry_at', entry.value->'retry_at'));
      IF NOT (OLD.classifications ? entry.key) AND applied->>'requires_review' = 'false' THEN
        INSERT INTO public.nb_concept_history(tenant_id, course_id, proposal_id, concept_id, kind, detail)
        VALUES (NEW.tenant_id, NEW.course_id, NEW.proposal_id, entry.key, 'automatic_approval', applied);
      END IF;
    END LOOP;
  END IF;
  IF OLD.status = 'processing' AND NEW.status IN ('queued', 'failed') THEN
    INSERT INTO public.nb_concept_history(tenant_id, course_id, proposal_id, concept_id, kind, detail)
    SELECT NEW.tenant_id, NEW.course_id, NEW.proposal_id, concept->>'id', 'evaluation',
           jsonb_build_object('score', null, 'threshold', null, 'attempt', NEW.attempt_number,
             'error', coalesce(NEW.error_code, 'scoring_failed'), 'rubric', 'concept-confidence-v1',
             'provider', null, 'model', null, 'model_version', null, 'evidence_ids', null,
             'retry_at', CASE WHEN NEW.status = 'queued' THEN NEW.next_attempt END)
    FROM public.records r
    CROSS JOIN LATERAL jsonb_array_elements(r.data->'extracted'->'concepts') AS concept
    WHERE r.tenant_id=NEW.tenant_id AND r.course_id=NEW.course_id AND r.id=NEW.proposal_id
      AND r.kind='knowledge_proposal' AND concept ? 'id'
      AND NOT coalesce((NEW.results->(concept->>'id')) ? 'score', false)
      AND (NEW.results->(concept->>'id')->>'attempt') IS DISTINCT FROM NEW.attempt_number::text;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nb_classify_concept_results() FROM PUBLIC;
CREATE TRIGGER nb_classify_concept_results BEFORE UPDATE OF results, status ON public.nb_concept_evaluation
  FOR EACH ROW EXECUTE FUNCTION public.nb_classify_concept_results();

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'notch_engine') THEN
    GRANT UPDATE (attempt_number, next_attempt) ON public.nb_concept_evaluation TO notch_engine;
  END IF;
END $$;
"""

REVERSE = """
DROP TRIGGER nb_classify_concept_results ON public.nb_concept_evaluation;
DROP FUNCTION public.nb_classify_concept_results();
DROP TRIGGER nb_concept_history_append_only ON public.nb_concept_history;
DROP FUNCTION public.nb_refuse_concept_history_mutation();
"""


class Migration(migrations.Migration):
    dependencies = [("knowledge", "0001_concept_evaluation")]
    operations = [
        migrations.AddField("conceptevaluation", "classifications",
                            models.JSONField(default=dict, db_default={})),
        migrations.AddField("conceptevaluation", "attempt_number",
                            models.PositiveSmallIntegerField(default=0, db_default=0)),
        migrations.AddField("conceptevaluation", "next_attempt", models.DateTimeField(db_default=Now())),
        migrations.CreateModel(
            name="ConceptHistory",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("tenant_id", models.TextField()),
                ("course_id", models.TextField()),
                ("proposal_id", models.TextField()),
                ("concept_id", models.TextField()),
                ("kind", models.TextField()),
                ("detail", models.JSONField()),
                ("occurred_at", models.DateTimeField(db_default=Now())),
            ],
            options={"db_table": "nb_concept_history", "indexes": [
                models.Index(fields=["tenant_id", "course_id", "proposal_id", "concept_id"],
                             name="nb_concept_history_revision"),
            ]},
        ),
        migrations.RunSQL(HISTORY, REVERSE),
    ]
