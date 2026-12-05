from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("accounts", "0001_initial")]
    operations = [
        migrations.RunSQL(
            sql="""
                CREATE FUNCTION nb_audit_append_only() RETURNS trigger
                LANGUAGE plpgsql AS $$
                BEGIN
                    RAISE EXCEPTION 'nb_audit_event is append-only';
                END;
                $$;
                CREATE TRIGGER nb_audit_no_mutation
                BEFORE UPDATE OR DELETE ON nb_audit_event
                FOR EACH ROW EXECUTE FUNCTION nb_audit_append_only();
            """,
            reverse_sql="""
                DROP TRIGGER nb_audit_no_mutation ON nb_audit_event;
                DROP FUNCTION nb_audit_append_only();
            """,
        ),
    ]
