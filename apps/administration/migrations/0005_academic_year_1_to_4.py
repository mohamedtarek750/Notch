"""Students are in study year 1 to 4. Stops if any profile still holds a later year, instead of
changing it silently; correct those profiles first."""

from django.db import migrations, models
from django.db.models import Q


def refuse_out_of_range(apps, schema_editor):
    with schema_editor.connection.cursor() as cursor:
        # nb_academic_profile has row-level security; count across tenants one tenant at a time.
        cursor.execute("SELECT id FROM tenants")
        tenants = [row[0] for row in cursor.fetchall()]
        total = 0
        for tenant in tenants:
            cursor.execute("SELECT set_config('app.tenant_id', %s, true)", [tenant])
            cursor.execute("SELECT count(*) FROM nb_academic_profile WHERE academic_year > 4")
            total += cursor.fetchone()[0]
    if total:
        raise RuntimeError(f"{total} academic profile(s) have a study year above 4. Correct them before migrating.")


class Migration(migrations.Migration):
    dependencies = [("administration", "0004_academic_term_semester_course_term")]

    operations = [
        migrations.RunPython(refuse_out_of_range, migrations.RunPython.noop),
        migrations.RemoveConstraint("academicprofile", "nb_academic_profile_year"),
        migrations.AddConstraint("academicprofile", models.CheckConstraint(
            condition=Q(academic_year__isnull=True) | Q(academic_year__gte=1, academic_year__lte=4),
            name="nb_academic_profile_year_1_4")),
    ]
