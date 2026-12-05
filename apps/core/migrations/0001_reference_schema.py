import logging

from django.conf import settings
from django.db import migrations

logger = logging.getLogger(__name__)


def apply_reference_schema(schema_editor):
    sql_dir = settings.BASE_DIR / "reference" / "tilwa" / "migrations"
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations "
            "(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"
        )
        for sql_file in sorted(sql_dir.glob("[0-9]*.sql")):
            cursor.execute("SELECT 1 FROM schema_migrations WHERE name = %s", [sql_file.name])
            if cursor.fetchone() is None:
                cursor.execute(sql_file.read_text(encoding="utf-8"))
                cursor.execute("INSERT INTO schema_migrations (name) VALUES (%s)", [sql_file.name])


def insert_tenant(apps, schema_editor):
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO tenants (id, name, synthetic) VALUES (%s, %s, false) "
            "ON CONFLICT (id) DO NOTHING",
            [settings.NOTCH_TENANT_ID, settings.NOTCH_TENANT_ID],
        )
        if cursor.rowcount == 0:
            cursor.execute("SELECT name, synthetic FROM tenants WHERE id = %s", [settings.NOTCH_TENANT_ID])
            existing = cursor.fetchone()
            if existing is not None and existing != (settings.NOTCH_TENANT_ID, False):
                logger.warning("Existing tenant has a different name or synthetic value")


class ReferenceSchemaSQL(migrations.RunSQL):
    def __init__(self):
        super().__init__(sql=migrations.RunSQL.noop)

    def database_forwards(self, app_label, schema_editor, from_state, to_state):
        apply_reference_schema(schema_editor)


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [ReferenceSchemaSQL(), migrations.RunPython(insert_tenant)]
