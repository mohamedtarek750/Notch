"""Local demo only: publish the official SUT DSAI curriculum and assign it to student@notch.test.

Run after import_reference_course CET351 and seed_demo:

  docker compose run --rm -e DJANGO_DEBUG=True app python manage.py seed_demo_roadmap [--sample-records]

The curriculum comes from the official SUT study map (fixtures/sut_dsai_study_map.json, extracted
with import_study_map, no AI model). The demo course CET351 is linked explicitly to the curriculum
entry with the same code, which is the admin decision this command stands in for. It goes through
the same draft → validation → explicit publication path as the admin API, and never re-publishes.
`--sample-records` adds clearly labelled sample completions for Levels 1-2 so the demo shows the
completed state; they are demo data for the demo login only.
"""

import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.accounts.services import audit
from apps.core.middleware import tenant_context
from apps.courses import academic, curriculum
from apps.courses.models import AcademicRecord
from apps.courses.services import CatalogError
from apps.courses.views import _audit_reference
from apps.reference.records import RecordRepository

FIXTURE = Path(__file__).resolve().parents[2] / "fixtures" / "sut_dsai_study_map.json"
FACULTY = ("sut-cet", {"en": "Computer Engineering Technology", "ar": "تكنولوجيا هندسة الحاسبات"})
MAJOR = ("sut-dsai", {"en": "Data Science and Artificial Intelligence Technology", "ar": "تكنولوجيا علوم البيانات والذكاء الاصطناعي"})
LINKS = {"CET351": "CET351"}  # curriculum code -> existing platform course id
STUDENT = "demo-student"
SAMPLE_TERMS = {1: "2024/2025", 2: "2025/2026"}


class Command(BaseCommand):
    help = "Publish the SUT DSAI curriculum and assign it to the demo student (local development only)."

    def add_arguments(self, parser):
        parser.add_argument("--sample-records", action="store_true", help="Add labelled sample completions for Levels 1-2.")

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("The demo roadmap is for local development only (DJANGO_DEBUG is off).")
        content = json.loads(FIXTURE.read_text(encoding="utf-8"))
        major_audit = lambda action, major: audit(None, action, "major", _audit_reference(major))  # noqa: E731
        account_audit = lambda action, account: audit(None, action, "account", str(account.id))  # noqa: E731
        try:
            with tenant_context():
                repo = RecordRepository()
                if repo.get_faculty(FACULTY[0]) is None:
                    repo.create_faculty(FACULTY[0], {"name": FACULTY[1]})
                if repo.get_major(MAJOR[0]) is None:
                    repo.create_major(MAJOR[0], {"name": MAJOR[1], "facultyId": FACULTY[0]})
                for level in content["levels"]:
                    for term in level["terms"]:
                        for course in term["courses"]:
                            if course["code"] in LINKS and repo.get_course(LINKS[course["code"]]) is not None:
                                course["courseId"] = LINKS[course["code"]]
                releases = curriculum.list_curricula(MAJOR[0])["releases"]
                if releases:
                    version = max(r["version"] for r in releases)
                    self.stdout.write(f"Curriculum already published (version {version}); nothing re-published.")
                else:
                    draft = curriculum.create_draft(
                        {**content, "majorId": MAJOR[0], "label": "2026"}, audit=major_audit,
                    )
                    self.stdout.write(f"Draft: {len(draft['blocking'])} blocking, {len(draft['warnings'])} warning issue types.")
                    version = curriculum.publish_draft(
                        draft["draft_id"], draft["revision"], True, audit=major_audit,
                    )["version"]
                    self.stdout.write(f"Published version {version}.")
                account = academic.student_account(STUDENT)
                current = academic.current_assignment(account)
                if current is None or (current.major_id, current.version) != (MAJOR[0], version):
                    academic.assign_curriculum(None, STUDENT, MAJOR[0], version, audit=account_audit)
                    self.stdout.write(f"Assigned version {version} to student@notch.test.")
                if options["sample_records"] and not AcademicRecord.objects.filter(account=account).exists():
                    count = 0
                    for level in content["levels"]:
                        if level["level"] not in SAMPLE_TERMS:
                            continue
                        for term in level["terms"]:
                            for course in term["courses"]:
                                code = course["code"]
                                if course.get("kind") == "elective":
                                    group = next((g for g in content["electiveGroups"] if g["code"] == code), None)
                                    if not group or not group["options"]:
                                        continue
                                    code = group["options"][0]["code"]
                                academic.record_status(
                                    None, STUDENT, code, f"{term['label']} {SAMPLE_TERMS[level['level']]} (sample)", "completed",
                                    audit=account_audit,
                                )
                                count += 1
                    self.stdout.write(f"Added {count} sample completions (demo data).")
        except CatalogError as error:
            raise CommandError(f"{error.code}: {error.message} {error.details or ''}") from None
        self.stdout.write(self.style.SUCCESS("Demo roadmap ready for student@notch.test."))
