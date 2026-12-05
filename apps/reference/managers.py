from contextlib import contextmanager
from contextvars import ContextVar

from django.db import connection, models

from .schemas import validate_record


class TenantContextError(RuntimeError):
    """Raised when a tenant-scoped table is queried outside a tenant context."""


class ReadOnlyError(NotImplementedError):
    """Raised when Django tries a write that the table's owner (engine, trigger, repository) reserves."""


def current_tenant_id() -> str:
    """The tenant bound to the open transaction, or an empty string when none is bound."""
    if not connection.in_atomic_block:
        return ""
    with connection.cursor() as cursor:
        cursor.execute("SELECT current_setting('app.tenant_id', true)")
        return cursor.fetchone()[0] or ""


def require_tenant_id() -> str:
    tenant_id = current_tenant_id()
    if not tenant_id:
        raise TenantContextError(
            "Reference tables need a tenant context: use apps.core.middleware.tenant_context()."
        )
    return tenant_id


def _refuse(self, *args, **kwargs):
    raise ReadOnlyError(f"{self.model.__name__}: this operation is not allowed from Django")


def refusing(*names):
    """Class decorator: the named queryset methods raise ReadOnlyError."""

    def decorate(cls):
        for name in names:
            setattr(cls, name, _refuse)
        return cls

    return decorate


@refusing("raw")
class NoRawQuerySet(models.QuerySet):
    """raw() runs arbitrary SQL (even UPDATE ... RETURNING), so no queryset or manager offers it.

    connection.cursor() is out of reach of these guards: code that opens a cursor is trusted
    code. A static test (tests/test_no_raw_sql.py) lists the few files allowed to use it.
    Row-level security still applies to every cursor.
    """


class NoRawManager(models.Manager.from_queryset(NoRawQuerySet)):
    """Manager for tables without a tenant column (policy_versions)."""


class TenantQuerySet(NoRawQuerySet):
    pass


class TenantManager(models.Manager.from_queryset(TenantQuerySet)):
    """Refuses to build a queryset outside a tenant context and pins it to that tenant.

    Every model sets Meta.base_manager_name = "objects", so Django's internal
    `_base_manager` is this guarded manager too, not an unguarded default.
    """

    def get_queryset(self):
        return super().get_queryset().filter(tenant_id=require_tenant_id())


_permits = ContextVar("reference_insert_permits", default=frozenset())


@contextmanager
def repository_insert(table):
    """Held only by the repository that owns `table` ("records" or "km_build_jobs") while it inserts."""
    token = _permits.set(_permits.get() | {table})
    try:
        yield
    finally:
        _permits.reset(token)


def repository_insert_active(table) -> bool:
    return table in _permits.get()


def is_fresh_queued_job(job) -> bool:
    """The only km_build_jobs row Django may create: queued, unleased, no failures."""
    return job.status == "queued" and job.lease_token is None and job.lease_until is None and job.failures == 0


WRITES = ("create", "get_or_create", "update_or_create", "bulk_create", "bulk_update",
          "update", "delete", "_insert", "_update")
WRITES_BUT_INSERT = tuple(name for name in WRITES if name != "_insert")


@refusing(*WRITES)
class ReadOnlyQuerySet(TenantQuerySet):
    """Rows are written by the engine or a trigger."""


@refusing(*WRITES_BUT_INSERT)
class InsertOnlyQuerySet(TenantQuerySet):
    """Rows can be added only while the repository holds repository_insert("records")."""

    def _insert(self, objs, *args, **kwargs):
        if not repository_insert_active("records"):
            raise ReadOnlyError(f"{self.model.__name__}: rows are added through RecordRepository only")
        for row in objs:
            # D23 and D18 hold on the insert path itself, not only in the repository.
            validate_record(row.kind, row.data)
        return super()._insert(objs, *args, **kwargs)


@refusing(*(name for name in WRITES_BUT_INSERT if name != "update"))
class BuildJobQuerySet(TenantQuerySet):
    """Django may add fresh queued jobs (BuildJobRepository) and set status to cancelled."""

    def update(self, **kwargs):
        if kwargs != {"status": "cancelled"}:
            raise ReadOnlyError("RefBuildJob: Django may only set status='cancelled'")
        return super().update(**kwargs)

    def _insert(self, objs, *args, **kwargs):
        if not repository_insert_active("km_build_jobs"):
            raise ReadOnlyError("RefBuildJob: jobs are added through BuildJobRepository only")
        if not all(is_fresh_queued_job(job) for job in objs):
            raise ReadOnlyError("RefBuildJob: Django may only insert queued, unleased jobs")
        return super()._insert(objs, *args, **kwargs)


class ReadOnlyTenantManager(TenantManager.from_queryset(ReadOnlyQuerySet)):
    """Tenant-scoped manager for tables the engine or a trigger writes."""


class InsertOnlyTenantManager(TenantManager.from_queryset(InsertOnlyQuerySet)):
    """Tenant-scoped manager for records: inserts only, only through the repository."""


class BuildJobManager(TenantManager.from_queryset(BuildJobQuerySet)):
    """Tenant-scoped manager for km_build_jobs: queued inserts and cancel only."""
