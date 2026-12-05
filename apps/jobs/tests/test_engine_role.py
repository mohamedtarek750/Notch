"""The engine role gets exactly the grants in engine-jobs.md (D10): no learner data."""

import psycopg
import pytest

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize(
    "table",
    ["nb_interaction_event", "nb_account", "nb_learner", "nb_consent_record", "nb_mastery_snapshot",
     "nb_audit_event", "nb_delivery", "auth_sessions"],
)
def test_engine_cannot_read_learner_or_account_tables(engine_conn, table):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        engine_conn.execute(f"SELECT 1 FROM {table} LIMIT 1")


def test_engine_reads_its_job_table_and_course_content(engine_conn):
    for table in ("nb_engine_job", "records", "material_versions", "evidence_chunks", "km_build_jobs",
                  "policy_versions", "memberships", "course_access"):
        engine_conn.execute(f"SELECT 1 FROM {table} LIMIT 1")


def test_engine_cannot_rewrite_what_django_owns_on_the_job(engine_conn):
    for column in ("payload", "kind", "course_id", "requested_by", "idempotency_key"):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            engine_conn.execute(f"UPDATE nb_engine_job SET {column} = {column}")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        engine_conn.execute("DELETE FROM nb_engine_job")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        engine_conn.execute(
            "INSERT INTO nb_engine_job (id, kind, course_id, requested_by, payload, idempotency_key) "
            "VALUES (gen_random_uuid(), 'build_request', 'c', 'u', '{}', 'k')")
    engine_conn.execute("UPDATE nb_engine_job SET status = status, result = result, error_code = error_code")


def test_engine_role_has_no_elevated_attributes(engine_conn):
    row = engine_conn.execute(
        "SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = current_user"
    ).fetchone()
    assert row == (False, False, False, False)
