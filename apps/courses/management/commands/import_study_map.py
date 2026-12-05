"""Create curriculum drafts from an official SUT study map (no AI model, nothing published).

  python manage.py import_study_map --bbox map.html --list
  python manage.py import_study_map --bbox map.html --program "Computer Science Technology Program" \\
      --major M1 --label 2026 [--dry-run]

`--bbox` is the output of `pdftotext -bbox-layout <study map>.pdf map.html` (poppler-utils), so the
command itself needs no PDF library. `--pdf` runs pdftotext for you where it is installed. The
result is only a draft: an admin reviews the reported issues, corrects it and publishes it
explicitly through /api/v1/admin/curricula.
"""

import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.accounts.services import audit
from apps.core.middleware import tenant_context
from apps.courses import curriculum
from apps.courses.services import CatalogError
from apps.courses.study_map_extract import extract
from apps.courses.views import _audit_reference


def _read_bbox(options) -> tuple[str, str, str, str]:
    if options["pdf"]:
        source = Path(options["pdf"])
        if shutil.which("pdftotext") is None:
            raise CommandError("pdftotext is not installed; run it elsewhere and pass --bbox.")
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder) / "map.html"
            subprocess.run(["pdftotext", "-bbox-layout", str(source), str(out)], check=True)
            text = out.read_text(encoding="utf-8")
        return text, source.name, hashlib.sha256(source.read_bytes()).hexdigest(), "application/pdf"
    if options["bbox"]:
        source = Path(options["bbox"])
        return source.read_text(encoding="utf-8"), source.name, hashlib.sha256(source.read_bytes()).hexdigest(), "text/html"
    raise CommandError("Pass --bbox or --pdf.")


class Command(BaseCommand):
    help = "Extract programs from an official study map and store one as a curriculum draft."

    def add_arguments(self, parser):
        parser.add_argument("--bbox")
        parser.add_argument("--pdf")
        parser.add_argument("--list", action="store_true", help="List the programs found and stop.")
        parser.add_argument("--program", help="Exact program title as listed.")
        parser.add_argument("--major", help="Existing major the curriculum belongs to.")
        parser.add_argument("--label", help="Version label, for example the intake year.")
        parser.add_argument("--dry-run", action="store_true", help="Print the draft instead of storing it.")

    def handle(self, *args, **options):
        text, name, digest, media_type = _read_bbox(options)
        programs = extract(text)
        pages = text.count("<page ")
        if options["list"]:
            for found in programs:
                courses = sum(len(t["courses"]) for level in found["levels"] for t in level["terms"])
                self.stdout.write(f"{found['programTitle']} | pages {found['sourcePages'][0]}-{found['sourcePages'][1]}"
                                  f" | {courses} courses | {len(found['notes'])} notes")
            return
        if not (options["program"] and options["major"] and options["label"]):
            raise CommandError("Pass --program, --major and --label (or --list).")
        found = next((p for p in programs if p["programTitle"] == options["program"]), None)
        if found is None:
            raise CommandError("Program not found; use --list to see the exact titles.")
        draft = {
            "majorId": options["major"],
            "label": options["label"],
            "programTitle": found["programTitle"],
            "source": {
                "fileName": name, "sha256": digest, "mediaType": media_type, "pages": pages,
                "pageRange": found["sourcePages"], "extractionNotes": found["notes"], "extractor": "sut-study-map-v1",
            },
            "levels": found["levels"],
            "electiveGroups": found["electiveGroups"],
        }
        if options["dry_run"]:
            self.stdout.write(json.dumps(draft, ensure_ascii=False, indent=2))
            return
        with tenant_context():
            try:
                view = curriculum.create_draft(
                    draft, audit=lambda action, major: audit(None, action, "major", _audit_reference(major))
                )
            except CatalogError as error:
                raise CommandError(f"{error.code}: {error.message}") from None
        self.stdout.write(
            f"Draft {view['draft_id']} revision {view['revision']}: "
            f"{len(view['blocking'])} blocking and {len(view['warnings'])} warning issue types. Nothing is published."
        )
