"""Static guard (D23): raw SQL, `.raw(` and `cursor()` in apps/ are counted per file.

Models cannot guard `connection.cursor()`, so this test pins every occurrence. Each file lists
the exact number of matches it may contain for each pattern; any added or removed occurrence
fails the test, so a new cursor write in a "trusted" file cannot slip in. Migrations are
excluded by path. To change a count, review the new occurrence and update the entry below
with the reason.

Patterns: raw = `.raw(` call, cursor = `cursor()` call or mention, sql = a string literal that
starts with SELECT / INSERT INTO / UPDATE / DELETE FROM.
"""

import re
from pathlib import Path

APPS = Path(__file__).resolve().parents[2]
THIS_FILE = "reference/tests/test_no_raw_sql.py"  # the only exempt file: it spells the patterns out

PATTERNS = {
    "raw": re.compile(r"\.raw\("),
    "cursor": re.compile(r"cursor\(\)"),
    "sql": re.compile(r"""["']\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s""", re.IGNORECASE),
}


def counts(raw, cursor, sql):
    return {"raw": raw, "cursor": cursor, "sql": sql}


# file -> (exact expected counts, reason for every remaining occurrence)
ALLOWED = {
    "core/middleware.py": (
        counts(0, 2, 3),
        "tenant_context: cursor to read the previous app.tenant_id, set it, and restore it (2 cursors, 3 SQL)",
    ),
    "reference/managers.py": (
        counts(0, 2, 1),
        "current_tenant_id: one cursor and one SELECT current_setting; the second cursor() is the NoRawQuerySet docstring",
    ),
    "reference/records.py": (
        counts(0, 10, 10),
        "create_graph_release and lock_catalog: advisory locks (2 cursors, 2 SQL); "
        "save_qb_settings and update_course: scoped UPDATEs (2 cursors, 2 SQL); "
        "update_catalog_entry: Admin Portal UPDATE of one faculty or major record, scoped by tenant/kind/id (1 cursor, 1 SQL); "
        "remove_question_draft: scoped DELETE of a pending engine draft, D34 (1 cursor, 1 SQL); "
        "review_evidence_page: D35 UPDATE of status/review_note only, filtered by tenant/course/version/id (1 cursor, 1 SQL); "
        "publish_material_version: D36 UPDATE of status and two rights flags only, scoped by tenant/course/material (1 cursor, 1 SQL); "
        "update_prerequisite_proposal: T-08d UPDATE of one reviewed prerequisite-extraction proposal, never a published one (1 cursor, 1 SQL); "
        "auto_approve_material_version: no-review UPDATE of pending pages to approved, scoped by tenant/course/version (1 cursor, 1 SQL)",
    ),
    "accounts/onboarding.py": (
        counts(0, 0, 3),
        "No SQL: three validation messages that start with the word \"Select\" (\"Select a valid option.\")",
    ),
    "knowledge/auto.py": (
        counts(0, 1, 1),
        "claim: per-course pg_try_advisory_xact_lock so concurrent reads skip the automatic graph step (1 cursor, 1 SQL)",
    ),
    "staff/bank.py": (
        counts(0, 1, 1),
        "auto_approve_drafts: per-course pg_try_advisory_xact_lock so concurrent reads skip automatic approval (1 cursor, 1 SQL)",
    ),
    "knowledge/tests/test_auto.py": (
        counts(0, 3, 12),
        "no-review tests: seed material/evidence/proposal rows as the engine would, read back page and version status; "
        "hold and release the per-course advisory lock from a second connection and read app.tenant_id",
    ),
    "knowledge/tests/test_hierarchy.py": (
        counts(0, 1, 3),
        "concurrency test: read app.tenant_id, then hold and release the per-course graph advisory lock from a second connection",
    ),
    "reference/build_jobs.py": (
        counts(0, 1, 1),
        "_lock_course: advisory lock shared with the engine (1 cursor, 1 SQL)",
    ),
    "core/tests/test_foundations.py": (
        counts(0, 7, 15),
        "T-01 tests: RLS, schema_migrations, role checks and fixture cleanup",
    ),
    "reference/tests/test_guards.py": (
        counts(8, 1, 20),
        "tests that prove raw() is refused (8 .raw calls), play the engine and inspect information_schema",
    ),
    "reference/tests/test_more_kinds.py": (
        counts(0, 3, 5),
        "tests that insert engine-owned rows (proposals, fingerprints) and play the engine on build jobs",
    ),
    "reference/tests/test_catalog_accessors.py": (
        counts(0, 0, 3),
        "catalog tests: seed another tenant and a layout; inspect the transaction advisory lock",
    ),
    "reference/tests/test_records.py": (
        counts(0, 1, 2),
        "seeds material_versions and evidence_chunks for the graph_release index test",
    ),
    "jobs/service.py": (
        counts(0, 1, 1),
        "_notify: SELECT pg_notify after commit to wake the engine (1 cursor, 1 SQL; no table access)",
    ),
    "staff/tests/test_lecture_order.py": (
        counts(0, 1, 2),
        "T-18 tests: seed engine-owned material_versions rows and mark one non-current for a revision",
    ),
    "jobs/tests/test_engine_role.py": (
        counts(0, 0, 7),
        "T-07 tests that connect as the engine role and prove which statements it is refused",
    ),
    "jobs/tests/test_engine_kinds.py": (
        counts(0, 5, 16),
        "T-07 D34 end-to-end tests: seed material/evidence/exam/record rows, quarantine and re-approve evidence, clean up, "
        "read page status after the automatic approval; tutor-consent check reads through the engine role's own cursor; "
        "staged-review import test reads evidence_chunks status (read-only SELECT)",
    ),
    "learning/tests/test_d43_events.py": (
        counts(0, 4, 4),
        "T-12 privacy tests: seed one material version and evidence chunk, mark it not sendable to the model, "
        "scan every table for a question marker and introspect nb_scope_miss_counter columns",
    ),
    "jobs/tests/test_engine_run.py": (
        counts(0, 3, 5),
        "T-07 end-to-end tests: seed engine-owned material_versions/evidence_chunks, read km_build_jobs, clean up",
    ),
}


def python_files():
    for path in APPS.rglob("*.py"):
        relative = path.relative_to(APPS)
        if "migrations" in relative.parts:
            continue
        yield relative.as_posix(), path


def test_every_occurrence_is_pinned():
    mismatches = []
    for relative, path in python_files():
        if relative == THIS_FILE:
            continue
        text = path.read_text(encoding="utf-8")
        actual = {name: len(pattern.findall(text)) for name, pattern in PATTERNS.items()}
        expected = ALLOWED[relative][0] if relative in ALLOWED else counts(0, 0, 0)
        if actual != expected:
            mismatches.append(f"{relative}: found {actual}, allowed {expected}")
    assert not mismatches, mismatches


def test_allowlist_has_no_stale_entries():
    existing = {relative for relative, _ in python_files()}
    assert set(ALLOWED) <= existing
    for relative, (expected, reason) in ALLOWED.items():
        assert reason and any(expected.values()), f"{relative}: remove entries that allow nothing"

