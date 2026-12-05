"""Management command: import_reference_course CET351 (D6, D18, D23, CEO ruling 2)."""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.core.middleware import tenant_context
from apps.reference.records import RecordRepository

SUPPORTED_COURSE = "CET351"
FIXTURE_PATH = Path(__file__).resolve().parents[2] / "fixtures" / "cet351.json"

SKIP_SUMMARY = (
    "Skipped Faculty/Major/study map: none defined in reference/tilwa (D6: no invented data).",
    (
        "Skipped domain-seed items (7: item:recall-a, item:recall-b, item:choose-a, "
        "item:choose-b, item:justify-a, item:critique-a, item:transfer-a) — "
        "CEO ruling 2 / D18: seed items omit required ItemData fields "
        "(difficulty, evidenceIds, rubric) and include deferred open item justify-a."
    ),
    (
        "Skipped domain-seed non-catalog records (8: session:foundations, "
        "assignment:evaluation, announcement:welcome, calendar:assignment, calendar:quiz, "
        "quality:baseline, preferences, historical events) — "
        "CEO ruling 2 / D18 / D19 / D23: kinds are outside WRITABLE_KINDS."
    ),
    (
        "Skipped pilot material sources (8: CET351-L1..CET351-L6, GFG-UMBRELLA, "
        "TILWA-PILOT-FOUNDATIONS) — CEO ruling 2 / Open item 2 / data-model.md L1: "
        "material_versions and evidence_chunks are engine-owned read-only tables in Django."
    ),
)


class Command(BaseCommand):
    help = "Import reference course content (CET351 and its objectives) into the shared DB."

    def add_arguments(self, parser) -> None:
        parser.add_argument("course_code", type=str, help="Reference course code (e.g. CET351)")

    def handle(self, *args, **options) -> None:
        course_code: str = options["course_code"].strip()
        if course_code != SUPPORTED_COURSE:
            raise CommandError(
                f"Unsupported reference course {course_code!r}; only {SUPPORTED_COURSE!r} is supported."
            )

        payload = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))
        course_id = payload["course_id"]
        course_data = payload["course"]["data"]
        objectives = payload["objectives"]

        with tenant_context():
            repo = RecordRepository()
            existing_course = repo.get_course(course_id)
            if existing_course is None:
                from apps.administration import terms

                repo.create_course(course_id, course_data)
                try:
                    term = terms.link_new_course(course_id)
                except terms.TermError as error:
                    raise CommandError(error.message) from None
                course_status = f"created (unplaced, majorId=None, term={term.code})"
            else:
                course_status = "already present (unchanged)"

            existing_obj_ids = {r.id for r in repo.list_objectives(course_id)}
            created_objectives = 0
            reused_objectives = 0
            for entry in objectives:
                record_id = entry["id"]
                if record_id in existing_obj_ids:
                    reused_objectives += 1
                else:
                    repo.create_objective(course_id, record_id, entry["data"])
                    created_objectives += 1

        self.stdout.write(
            f"Imported reference course {course_id}: course={course_status}, "
            f"objectives_created={created_objectives}, objectives_existing={reused_objectives}."
        )
        for line in SKIP_SUMMARY:
            self.stdout.write(line)
