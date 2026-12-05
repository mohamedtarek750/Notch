"""Row-level tenant isolation for the Admin Portal tables, as for the academic record tables."""

from django.db import migrations

TABLES = ("nb_academic_profile", "nb_academic_term", "nb_institution_settings")

FORWARD = "".join(f"""
ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY;
CREATE POLICY {table}_tenant ON public.{table}
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
""" for table in TABLES)

REVERSE = "".join(f"""
DROP POLICY {table}_tenant ON public.{table};
ALTER TABLE public.{table} NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.{table} DISABLE ROW LEVEL SECURITY;
""" for table in TABLES)


class Migration(migrations.Migration):
    dependencies = [("administration", "0002_admin_groups")]

    operations = [migrations.RunSQL(FORWARD, REVERSE)]
