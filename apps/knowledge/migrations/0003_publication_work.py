from django.db import migrations, models
from django.db.models.functions import Now

QUEUE = """
ALTER TABLE public.nb_publication_work ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nb_publication_work FORCE ROW LEVEL SECURITY;
CREATE POLICY nb_publication_tenant ON public.nb_publication_work
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));

CREATE FUNCTION public.nb_schedule_graph() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM current_setting('app.tenant_id', true) THEN
    RAISE EXCEPTION 'Publication tenant mismatch';
  END IF;
  IF NEW.classifications IS DISTINCT FROM OLD.classifications
     OR NEW.decisions IS DISTINCT FROM OLD.decisions THEN
    INSERT INTO public.nb_publication_work(tenant_id, course_id, kind, next_attempt)
    VALUES (NEW.tenant_id, NEW.course_id, 'graph', now())
    ON CONFLICT (tenant_id, course_id, kind) DO UPDATE
    SET next_attempt=now(), failures=0, error='', generation=nb_publication_work.generation+1;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.nb_schedule_graph() FROM PUBLIC;
CREATE TRIGGER nb_schedule_graph AFTER UPDATE ON public.nb_concept_evaluation
  FOR EACH ROW EXECUTE FUNCTION public.nb_schedule_graph();
"""

REVERSE = """
DROP TRIGGER nb_schedule_graph ON public.nb_concept_evaluation;
DROP FUNCTION public.nb_schedule_graph();
"""


class Migration(migrations.Migration):
    dependencies = [("knowledge", "0002_concept_review_history")]
    operations = [
        migrations.CreateModel(
            name="PublicationWork",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("tenant_id", models.TextField()),
                ("course_id", models.TextField()),
                ("kind", models.CharField(max_length=5)),
                ("next_attempt", models.DateTimeField(db_default=Now())),
                ("failures", models.PositiveSmallIntegerField(default=0, db_default=0)),
                ("generation", models.PositiveBigIntegerField(default=0, db_default=0)),
                ("error", models.TextField(blank=True, db_default="")),
                ("source_at", models.DateTimeField(null=True)),
            ],
            options={"db_table": "nb_publication_work", "constraints": [
                models.UniqueConstraint(fields=["tenant_id", "course_id", "kind"], name="nb_publication_course_work"),
            ]},
        ),
        migrations.RunSQL(QUEUE, REVERSE),
    ]
