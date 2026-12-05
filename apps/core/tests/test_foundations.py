import importlib
from pathlib import Path

import pytest
from django.conf import settings
from django.db import connection

from apps.core.middleware import tenant_context


def test_tenant_context_is_available():
    module = importlib.import_module("apps.core.middleware")
    assert callable(module.tenant_context)


def scalar(sql, params=None):
    with connection.cursor() as cursor:
        cursor.execute(sql, params or [])
        return cursor.fetchone()[0]


@pytest.mark.django_db(transaction=True)
def test_reference_migrations_and_tenant_row():
    files = sorted(p.name for p in (Path(settings.BASE_DIR) / "reference/tilwa/migrations").glob("[0-9]*.sql"))
    with connection.cursor() as cursor:
        cursor.execute("SELECT name FROM schema_migrations ORDER BY name")
        assert [row[0] for row in cursor.fetchall()] == files
        cursor.execute("SELECT id, name, synthetic FROM tenants")
        assert cursor.fetchall() == [(settings.NOTCH_TENANT_ID, settings.NOTCH_TENANT_ID, False)]


@pytest.fixture
def clean_test_users(transactional_db):
    yield
    with tenant_context(), connection.cursor() as cursor:
        cursor.execute("DELETE FROM users WHERE id IN (%s, %s)", ["t01-user", "t01-hidden"])


@pytest.mark.django_db(transaction=True)
def test_nested_tenant_context_keeps_rows_visible(tenant_ctx, clean_test_users):
    with connection.cursor() as cursor:
        cursor.execute("INSERT INTO users (tenant_id, id, name) VALUES (%s, %s, '{}'::jsonb)", [settings.NOTCH_TENANT_ID, 't01-user'])
    assert scalar("SELECT count(*) FROM users WHERE id = %s", ["t01-user"]) == 1
    with tenant_context():
        assert scalar("SELECT count(*) FROM users WHERE id = %s", ["t01-user"]) == 1


@pytest.mark.django_db(transaction=True)
def test_rls_outside_context(clean_test_users):
    with tenant_context():
        with connection.cursor() as cursor:
            cursor.execute("INSERT INTO users (tenant_id, id, name) VALUES (%s, %s, '{}'::jsonb)", [settings.NOTCH_TENANT_ID, 't01-hidden'])
    assert scalar("SELECT count(*) FROM users WHERE id = %s", ["t01-hidden"]) == 0
    with tenant_context():
        assert scalar("SELECT count(*) FROM users WHERE id = %s", ["t01-hidden"]) == 1


@pytest.mark.django_db(transaction=True)
def test_middleware_wraps_request(client):
    from django.http import HttpResponse
    from django.test import RequestFactory

    from apps.core.middleware import TenantMiddleware

    def view(request):
        return HttpResponse(scalar("SELECT current_setting('app.tenant_id', true)"))

    response = TenantMiddleware(view)(RequestFactory().get('/'))
    assert response.content.decode() == settings.NOTCH_TENANT_ID
    assert not scalar("SELECT current_setting('app.tenant_id', true)")

@pytest.mark.django_db(transaction=True)
def test_rls_test_rows_are_cleaned_up():
    with tenant_context():
        assert scalar("SELECT count(*) FROM users WHERE id IN (%s, %s)", ["t01-user", "t01-hidden"]) == 0

@pytest.mark.django_db(transaction=True)
def test_raw_sql_error_is_not_hidden_by_tenant_cleanup(caplog):
    from django.db import ProgrammingError

    with pytest.raises(ProgrammingError, match="t01_missing_table"):
        with tenant_context(), connection.cursor() as cursor:
            cursor.execute("SELECT * FROM t01_missing_table")
    assert "tenant" in caplog.text.lower()


@pytest.mark.django_db(transaction=True)
def test_application_role_cannot_bypass_rls():
    with connection.cursor() as cursor:
        cursor.execute("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")
        assert cursor.fetchone() == (False, False)


def test_existing_tenant_mismatch_is_logged(caplog):
    from unittest.mock import MagicMock

    migration = importlib.import_module("apps.core.migrations.0001_reference_schema")
    schema_editor = MagicMock()
    cursor = schema_editor.connection.cursor.return_value.__enter__.return_value
    cursor.rowcount = 0
    cursor.fetchone.return_value = ("different", True)
    migration.insert_tenant(None, schema_editor)
    assert "tenant" in caplog.text.lower()

@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("outer_exception", [False, True])
def test_cleanup_failure_after_success_is_logged_and_raised(caplog, outer_exception):
    calls = 0

    def fail_restore(execute, sql, params, many, context):
        nonlocal calls
        if "set_config('app.tenant_id'" in sql:
            calls += 1
            if calls == 2:
                raise RuntimeError("restore failed")
        return execute(sql, params, many, context)

    def run_context():
        with connection.execute_wrapper(fail_restore):
            with pytest.raises(RuntimeError, match="restore failed"), tenant_context():
                pass

    if outer_exception:
        try:
            raise ValueError("outer")
        except ValueError:
            run_context()
    else:
        run_context()
    assert "Failed to restore tenant context" in caplog.text


def test_existing_matching_tenant_is_not_logged(caplog):
    from unittest.mock import MagicMock

    migration = importlib.import_module("apps.core.migrations.0001_reference_schema")
    schema_editor = MagicMock()
    cursor = schema_editor.connection.cursor.return_value.__enter__.return_value
    cursor.rowcount = 0
    cursor.fetchone.return_value = (settings.NOTCH_TENANT_ID, False)
    migration.insert_tenant(None, schema_editor)
    cursor.execute.assert_any_call(
        "SELECT name, synthetic FROM tenants WHERE id = %s", [settings.NOTCH_TENANT_ID]
    )
    assert not caplog.records
