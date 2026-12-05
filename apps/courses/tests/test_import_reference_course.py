"""Tests for management command import_reference_course CET351 and fixture parity."""

import json
import re
from io import StringIO
from pathlib import Path

import pytest
from django.conf import settings
from django.core.management import CommandError, call_command

from apps.reference.models import RefEvidenceChunk, RefMaterialVersion, RefRecord
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db

FIXTURE_PATH = Path(__file__).resolve().parents[1] / "fixtures" / "cet351.json"

EXPECTED_OBJECTIVES = [
    ("recall.calculate", "حساب الاستدعاء", "Calculate recall", "recall"),
    ("metric.choose", "اختيار المقياس", "Choose a metric", "recall"),
    ("metric.justify", "تبرير الاختيار", "Justify the metric", "recall"),
    ("solution.review", "مراجعة خطوات الحل", "Review a solution", "recall"),
    ("gradient.transfer", "نقل فهم المشتقة", "Transfer derivative knowledge", "gradient"),
]

_STR_LITERAL = r"""(?:"(?P<{name}_d>(?:\\.|[^"\\])*)"|'(?P<{name}_s>(?:\\.|[^'\\])*)')"""


def _unquote(match: re.Match[str], prefix: str) -> str:
    val = match.group(f"{prefix}_d")
    if val is None:
        val = match.group(f"{prefix}_s")
    return val


def parse_domain_seed_strict(source: str) -> dict:
    """Test-only oracle parser for reference/tilwa/src/server/domain-seed.ts.

    Fails loudly if the course block, objective loop template, or expected 5 objective
    tuples cannot be parsed completely without silent row drops.
    """
    course_re = re.compile(
        r"""add\(\s*["']course:CET351["']\s*,\s*["']course["']\s*,\s*\{(?P<body>.*?)\}\s*\);""",
        re.DOTALL,
    )
    course_match = course_re.search(source)
    if not course_match:
        raise ValueError("Missing course:CET351 block in domain-seed.ts")

    body = course_match.group("body")
    course_data: dict = {"majorId": None}
    str_prop_re = re.compile(
        rf"(?P<key>[A-Za-z_][A-Za-z0-9_]*)\s*:\s*{_STR_LITERAL.format(name='val')}"
    )
    bool_prop_re = re.compile(r"(?P<key>[A-Za-z_][A-Za-z0-9_]*)\s*:\s*(?P<val>true|false)")
    bi_prop_re = re.compile(
        rf"(?P<key>[A-Za-z_][A-Za-z0-9_]*)\s*:\s*bi\(\s*"
        rf"{_STR_LITERAL.format(name='ar')}\s*,\s*{_STR_LITERAL.format(name='en')}\s*\)",
        re.DOTALL,
    )
    for m in str_prop_re.finditer(body):
        course_data[m.group("key")] = _unquote(m, "val")
    for m in bool_prop_re.finditer(body):
        course_data[m.group("key")] = m.group("val") == "true"
    for m in bi_prop_re.finditer(body):
        course_data[m.group("key")] = {"ar": _unquote(m, "ar"), "en": _unquote(m, "en")}

    obj_block_re = re.compile(r"const\s+objectives\s*=\s*\[(?P<rows>.*?)\];", re.DOTALL)
    obj_template_re = re.compile(
        r"for\s*\(\s*const\s*\[\s*id\s*,\s*ar\s*,\s*en\s*\]\s*of\s*objectives\s*\)\s*"
        r"add\(\s*`objective:\$\{id\}`\s*,\s*[\"']objective[\"']\s*,\s*\{(?P<tpl>.*?)\}\s*\);",
        re.DOTALL,
    )
    obj_block = obj_block_re.search(source)
    obj_tpl = obj_template_re.search(source)
    if not obj_block or not obj_tpl:
        raise ValueError("Missing objectives array or loop template in domain-seed.ts")

    tpl = obj_tpl.group("tpl")
    concept_re = re.compile(
        rf"conceptId\s*:\s*id\s*===\s*{_STR_LITERAL.format(name='mid')}\s*\?\s*"
        rf"{_STR_LITERAL.format(name='tval')}\s*:\s*{_STR_LITERAL.format(name='fval')}"
    )
    fixture_re = re.compile(r"fixture\s*:\s*(?P<fval>true|false)")
    concept_match = concept_re.search(tpl)
    fixture_match = fixture_re.search(tpl)
    if not concept_match or not fixture_match:
        raise ValueError("Unsupported objective template fields in domain-seed.ts")

    match_id = _unquote(concept_match, "mid")
    when_true = _unquote(concept_match, "tval")
    when_false = _unquote(concept_match, "fval")
    obj_fixture = fixture_match.group("fval") == "true"

    rows_text = obj_block.group("rows")
    raw_tuple_count = rows_text.count("[")
    row_re = re.compile(
        rf"\[\s*{_STR_LITERAL.format(name='id')}\s*,\s*"
        rf"{_STR_LITERAL.format(name='ar')}\s*,\s*{_STR_LITERAL.format(name='en')}\s*\]"
    )
    objectives = []
    for rm in row_re.finditer(rows_text):
        oid = _unquote(rm, "id")
        objectives.append(
            {
                "id": f"objective:{oid}",
                "data": {
                    "objectiveId": oid,
                    "title": {"ar": _unquote(rm, "ar"), "en": _unquote(rm, "en")},
                    "conceptId": when_true if oid == match_id else when_false,
                    "fixture": obj_fixture,
                },
            }
        )

    if len(objectives) != raw_tuple_count or len(objectives) != 5:
        raise ValueError(
            f"Expected all 5 objectives without drops; parsed {len(objectives)} of {raw_tuple_count} tuples."
        )

    return {
        "course_id": "CET351",
        "course": {"id": "course:CET351", "data": course_data},
        "objectives": objectives,
    }


def test_import_reference_course_cet351_loads_only_course_and_objectives_idempotently(tenant_ctx):
    repo = RecordRepository()
    out = StringIO()

    call_command("import_reference_course", "CET351", stdout=out)
    first_output = out.getvalue()

    course = repo.get_course("CET351")
    assert course is not None
    assert course.data.code == "CET351"
    assert course.data.majorId is None
    assert course.data.openEnrollment is True
    assert course.data.title.ar == "تعلّم الآلة"
    assert course.data.title.en == "Machine Learning"
    assert course.data.extra["fixture"] is True

    objectives = repo.list_objectives("CET351")
    assert len(objectives) == 5
    actual = [
        (o.data.objectiveId, o.data.title.ar, o.data.title.en, o.data.conceptId)
        for o in objectives
    ]
    assert actual == EXPECTED_OBJECTIVES
    assert all(o.data.fixture is True for o in objectives)

    # Ruling 2: no invented faculty/major, no items/sessions/assignments, no pilot materials.
    assert repo.list_faculties() == []
    assert repo.list_majors() == []
    assert repo.list_items("CET351") == []
    assert set(RefRecord.objects.values_list("kind", flat=True)) == {"course", "objective"}
    assert RefMaterialVersion.objects.count() == 0
    assert RefEvidenceChunk.objects.count() == 0

    # Output clearly explains what was skipped and why.
    assert "CET351" in first_output
    assert "item" in first_output.lower()
    assert "pilot" in first_output.lower()

    # Idempotency: assigning CET351 to a major and re-running keeps majorId and creates no duplicates.
    repo.create_faculty("faculty:real", {"name": {"ar": "هندسة", "en": "Engineering"}})
    repo.create_major(
        "major:real", {"name": {"ar": "حاسبات", "en": "Computing"}, "facultyId": "faculty:real"}
    )
    repo.update_course(
        "CET351",
        {
            "code": "CET351",
            "title": {"ar": "تعلّم الآلة", "en": "Machine Learning"},
            "majorId": "major:real",
            "openEnrollment": True,
        },
    )

    out2 = StringIO()
    call_command("import_reference_course", "CET351", stdout=out2)
    assert repo.get_course("CET351").data.majorId == "major:real"
    assert len(repo.list_objectives("CET351")) == 5
    assert len(repo.list_courses()) == 1


def test_import_reference_course_has_no_runtime_dependency_on_reference_tilwa(
    tenant_ctx, monkeypatch
):
    # In the production container image, reference/tilwa/src and pilot/ are not copied.
    monkeypatch.setattr(settings, "BASE_DIR", Path(settings.BASE_DIR) / "_no_reference_dir")
    out = StringIO()
    call_command("import_reference_course", "CET351", stdout=out)


    repo = RecordRepository()
    assert repo.get_course("CET351") is not None
    assert len(repo.list_objectives("CET351")) == 5
    assert not (Path(__file__).resolve().parents[1] / "reference_loader.py").exists()


def test_cet351_fixture_matches_reference_domain_seed_and_rejects_partial_parse():
    assert FIXTURE_PATH.exists(), "Committed fixture apps/courses/fixtures/cet351.json is missing"
    fixture_payload = json.loads(FIXTURE_PATH.read_text(encoding="utf-8"))

    seed_path = Path(settings.BASE_DIR) / "reference" / "tilwa" / "src" / "server" / "domain-seed.ts"
    if not seed_path.exists():
        # Container image copies only reference/tilwa/migrations, not reference/tilwa/src.
        pytest.skip("reference/tilwa/src/server/domain-seed.ts not present in container image")

    seed_source = seed_path.read_text(encoding="utf-8")
    parsed = parse_domain_seed_strict(seed_source)
    assert fixture_payload == parsed

    # Single-quoted objective entries parse cleanly, while dropped/malformed entries fail loudly.
    single_quoted = seed_source.replace(
        '["recall.calculate", "حساب الاستدعاء", "Calculate recall"]',
        "['recall.calculate', 'حساب الاستدعاء', 'Calculate recall']",
    )
    assert parse_domain_seed_strict(single_quoted) == parsed

    broken_row = seed_source.replace(
        '["recall.calculate", "حساب الاستدعاء", "Calculate recall"]',
        "[BROKEN_IDENT]",
    )
    with pytest.raises(ValueError, match="Expected all 5 objectives"):
        parse_domain_seed_strict(broken_row)


def test_import_reference_course_rejects_unknown_course_code(tenant_ctx):
    with pytest.raises(CommandError, match="Unsupported reference course"):
        call_command("import_reference_course", "UNKNOWN999")
