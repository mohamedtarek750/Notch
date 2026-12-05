"""Mandatory academic term per course, and terms identified by semester and year.

Non-destructive:
- existing terms get a semester and year derived from their code and academic year;
- every tenant gets a Fall 2026 term if it has none, made current only when no term is current;
- every existing course record without a term link is linked to the term named by its legacy
  `termCode` when that term exists, otherwise to Fall 2026. Existing links are kept.
Course records, enrollments, assignments and learning data are not touched.
"""

import datetime
import re

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
from django.db.models import Q

SEMESTERS = ("spring", "summer", "fall")
INITIAL = {"semester": "fall", "year": 2026, "code": "fall-2026", "name_en": "Fall 2026", "name_ar": "خريف 2026",
           "academic_year": "2026/2027", "starts_on": datetime.date(2026, 9, 1), "ends_on": datetime.date(2027, 1, 31)}


def _set_tenant(schema_editor, tenant_id):
    # Row-level security on these tables reads app.tenant_id; scope it to this transaction.
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("SELECT set_config('app.tenant_id', %s, true)", [tenant_id])


def _tenants(schema_editor):
    with schema_editor.connection.cursor() as cursor:
        cursor.execute("SELECT id FROM tenants ORDER BY id")
        tenants = [row[0] for row in cursor.fetchall()]
    return sorted(set(tenants) | {settings.NOTCH_TENANT_ID})


def backfill_semesters(apps, schema_editor):
    AcademicTerm = apps.get_model("administration", "AcademicTerm")
    for tenant in _tenants(schema_editor):
        _set_tenant(schema_editor, tenant)
        for term in AcademicTerm.objects.filter(tenant_id=tenant, semester__isnull=True):
            text = f"{term.code} {term.name_en}".lower()
            term.semester = next((s for s in SEMESTERS if s in text), "fall")
            years = re.findall(r"\d{4}", f"{term.code} {term.academic_year}")
            term.year = int(years[0]) if years else term.starts_on.year
            term.save(update_fields=["semester", "year"])


def assign_initial_term(apps, schema_editor):
    AcademicTerm = apps.get_model("administration", "AcademicTerm")
    CourseTerm = apps.get_model("administration", "CourseTerm")
    for tenant in _tenants(schema_editor):
        _set_tenant(schema_editor, tenant)
        with schema_editor.connection.cursor() as cursor:
            cursor.execute(
                "SELECT course_id, data->>'termCode' FROM records "
                "WHERE tenant_id = %s AND kind = 'course' AND course_id IS NOT NULL", [tenant])
            courses = cursor.fetchall()
        if not courses and tenant != settings.NOTCH_TENANT_ID:
            continue
        initial = AcademicTerm.objects.filter(tenant_id=tenant, semester="fall", year=2026).first()
        if initial is None:
            code_taken = AcademicTerm.objects.filter(tenant_id=tenant, code=INITIAL["code"]).exists()
            initial = AcademicTerm.objects.create(
                tenant_id=tenant, status="active", enrollment_open=True,
                **{**INITIAL, "code": f"{INITIAL['code']}-initial" if code_taken else INITIAL["code"]},
            )
        if not AcademicTerm.objects.filter(tenant_id=tenant, is_current=True).exists():
            initial.is_current = True
            if initial.status == "upcoming":
                initial.status = "active"
            initial.save(update_fields=["is_current", "status"])
        by_code = {t.code: t for t in AcademicTerm.objects.filter(tenant_id=tenant)}
        linked = set(CourseTerm.objects.filter(tenant_id=tenant).values_list("course_id", flat=True))
        CourseTerm.objects.bulk_create([
            CourseTerm(tenant_id=tenant, course_id=course_id, term=by_code.get(term_code or "", initial))
            for course_id, term_code in courses if course_id not in linked
        ])


RLS = """
ALTER TABLE public.nb_course_term ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nb_course_term FORCE ROW LEVEL SECURITY;
CREATE POLICY nb_course_term_tenant ON public.nb_course_term
  USING (tenant_id = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
"""
RLS_REVERSE = """
DROP POLICY nb_course_term_tenant ON public.nb_course_term;
ALTER TABLE public.nb_course_term NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.nb_course_term DISABLE ROW LEVEL SECURITY;
"""


class Migration(migrations.Migration):
    dependencies = [("administration", "0003_tenant_isolation"), ("core", "0001_reference_schema")]

    operations = [
        migrations.AddField("academicterm", "semester", models.CharField(max_length=6, null=True, choices=[(s, s) for s in SEMESTERS])),
        migrations.AddField("academicterm", "year", models.PositiveSmallIntegerField(null=True)),
        migrations.RunPython(backfill_semesters, migrations.RunPython.noop),
        migrations.AlterField("academicterm", "semester", models.CharField(max_length=6, choices=[(s, s) for s in SEMESTERS])),
        migrations.AlterField("academicterm", "year", models.PositiveSmallIntegerField()),
        migrations.AddConstraint("academicterm", models.UniqueConstraint(fields=["tenant_id", "year", "semester"], name="nb_academic_term_semester_year")),
        migrations.AddConstraint("academicterm", models.CheckConstraint(condition=Q(semester__in=SEMESTERS), name="nb_academic_term_semester")),
        migrations.AddConstraint("academicterm", models.CheckConstraint(condition=Q(year__gte=2000, year__lte=2100), name="nb_academic_term_year")),
        migrations.CreateModel(
            name="CourseTerm",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("tenant_id", models.TextField()),
                ("course_id", models.CharField(max_length=160)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("term", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="courses", to="administration.academicterm")),
            ],
            options={
                "db_table": "nb_course_term",
                "constraints": [models.UniqueConstraint(fields=["tenant_id", "course_id"], name="nb_course_term_course")],
            },
        ),
        migrations.RunSQL(RLS, RLS_REVERSE),
        migrations.RunPython(assign_initial_term, migrations.RunPython.noop),
    ]
