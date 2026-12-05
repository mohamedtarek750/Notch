import pytest
from django.apps import apps
from django.db import connection

from apps.reference.build_jobs import BuildJobRepository
from apps.reference.managers import ReadOnlyError, TenantContextError, repository_insert
from apps.reference.models import (
    ReadOnlyModel,
    RefBuildJob,
    RefCourseAccess,
    RefMaterialVersion,
    RefRecord,
    RefUser,
)
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db

ALL_MODELS = list(apps.get_app_config("reference").get_models())
TENANT_MODELS = [m for m in ALL_MODELS if m._meta.db_table != "policy_versions"]
READ_ONLY = [m for m in TENANT_MODELS if issubclass(m, ReadOnlyModel)]


def bil(text):
    return {"ar": f"ar {text}", "en": text}


def sql(statement, params=None):
    with connection.cursor() as cursor:
        cursor.execute(statement, params or [])
        return cursor.fetchall() if cursor.description else None


@pytest.fixture
def staff(tenant_ctx):
    RefUser(tenant_id="notch", id="t02-g", name={}).save(force_insert=True)
    RefCourseAccess(tenant_id="notch", user_id="t02-g", course_id="CT02", access_role="instructor").save(force_insert=True)
    return "t02-g"


@pytest.mark.parametrize("model", TENANT_MODELS, ids=lambda m: m.__name__)
def test_base_manager_is_the_guarded_manager(model):
    with pytest.raises(TenantContextError):
        model._base_manager.all()
    with pytest.raises((TenantContextError, ReadOnlyError)):
        model.objects.raw("SELECT 1")


@pytest.mark.parametrize("model", READ_ONLY, ids=lambda m: m.__name__)
def test_read_only_models_reject_every_write_and_raw(tenant_ctx, model):
    for manager in (model.objects, model._base_manager):
        with pytest.raises(ReadOnlyError):
            manager.update(tenant_id="x")
        with pytest.raises(ReadOnlyError):
            manager.all().delete()
        with pytest.raises(ReadOnlyError):
            manager.bulk_create([])
        with pytest.raises(ReadOnlyError):
            manager.bulk_update([], ["tenant_id"])
        with pytest.raises(ReadOnlyError):
            manager.create(tenant_id="x")
        with pytest.raises(ReadOnlyError):
            manager.all()._insert([], [])
        with pytest.raises(ReadOnlyError):
            manager.raw("SELECT 1")


@pytest.mark.parametrize("model", TENANT_MODELS, ids=lambda m: m.__name__)
def test_raw_is_refused_on_every_manager(tenant_ctx, model):
    for manager in (model.objects, model._base_manager):
        with pytest.raises(ReadOnlyError):
            manager.raw("SELECT 1")


def test_update_through_raw_is_refused(tenant_ctx):
    sql("INSERT INTO users(tenant_id,id,name) VALUES ('notch','t02-raw','{}'::jsonb)")
    with pytest.raises(ReadOnlyError):
        list(RefUser.objects.raw("UPDATE users SET name='{\"x\":1}'::jsonb WHERE id='t02-raw' RETURNING *"))
    assert sql("SELECT name::text FROM users WHERE id='t02-raw'")[0][0] == "{}"


def test_record_direct_inserts_are_refused(tenant_ctx):
    row = RefRecord(tenant_id="notch", id="direct", kind="item", course_id="CT02", data={"kind": "open"})
    with pytest.raises(ReadOnlyError):
        row.save(force_insert=True)
    with pytest.raises(ReadOnlyError):
        RefRecord.objects.all()._insert([row], ["tenant_id", "id", "kind", "course_id", "data"])
    with pytest.raises(ReadOnlyError):
        RefRecord._base_manager._insert([row], ["tenant_id", "id", "kind"])
    assert sql("SELECT count(*) FROM records WHERE id='direct'")[0][0] == 0


def test_repository_still_inserts_records(tenant_ctx):
    RecordRepository().create_faculty("faculty:ok", {"name": bil("F")})
    assert sql("SELECT count(*) FROM records WHERE id='faculty:ok'")[0][0] == 1


def test_record_queryset_is_insert_only(tenant_ctx):
    repo = RecordRepository()
    obj = {"objectiveId": "c:x", "title": bil("X"), "fixture": False}
    repo.create_objective("CT02", "objective:c:x", obj)
    repo.create_objective("CT03", "objective:c:x", {**obj, "title": bil("Other")})
    for manager in (RefRecord.objects, RefRecord._base_manager):
        with pytest.raises(ReadOnlyError):
            manager.filter(id="objective:c:x").update(data={})
        with pytest.raises(ReadOnlyError):
            manager.filter(id="objective:c:x").delete()
        with pytest.raises(ReadOnlyError):
            manager.bulk_create([RefRecord(tenant_id="notch", id="z", kind="item")])
        with pytest.raises(ReadOnlyError):
            manager.create(tenant_id="notch", id="z", kind="item")
        with pytest.raises(ReadOnlyError):
            manager.raw("SELECT * FROM records")
    assert [r.data.title.en for r in repo.list_objectives("CT03")] == ["Other"]
    assert [r.data.title.en for r in repo.list_objectives("CT02")] == ["X"]


def test_qb_settings_update_touches_only_its_own_course(tenant_ctx):
    repo = RecordRepository()
    base = {"kinds": {"choice": 3, "critique": 0, "open": 0, "transfer": 0},
            "difficulty": {"easy": 1, "medium": 1, "hard": 1}, "perConcept": 2}
    repo.save_qb_settings("CT02", base)
    repo.save_qb_settings("CT03", base)
    repo.save_qb_settings("CT02", {**base, "perConcept": 4})
    assert repo.get_qb_settings("CT02").data.perConcept == 4
    assert repo.get_qb_settings("CT03").data.perConcept == 2


def make_job(staff, key="k"):
    docs = [{"versionId": "mv1", "sourceKey": "L1", "title": "L1", "role": "instructor"}]
    return BuildJobRepository().enqueue("CT02", staff, "en", key, docs)


@pytest.mark.parametrize("changes", [
    {"status": "processing"}, {"status": "completed"}, {"failures": 0}, {"lease_token": "x"},
    {"next_attempt": None}, {"documents": []}, {"status": "cancelled", "failures": 0},
])
def test_build_job_queryset_update_is_limited_to_cancel(staff, changes):
    job = make_job(staff)
    with pytest.raises(ReadOnlyError):
        RefBuildJob.objects.filter(id=job.id).update(**changes)
    with pytest.raises(ReadOnlyError):
        RefBuildJob._base_manager.filter(id=job.id).update(**changes)


def test_build_job_queryset_allows_status_cancelled(staff):
    job = make_job(staff)
    assert RefBuildJob.objects.filter(id=job.id).update(status="cancelled") == 1


def test_build_job_other_writes_refused(staff):
    job = make_job(staff)
    row = RefBuildJob.objects.get(id=job.id)
    with pytest.raises(ReadOnlyError):
        row.save()
    with pytest.raises(ReadOnlyError):
        row.delete()
    with pytest.raises(ReadOnlyError):
        RefBuildJob.objects.filter(id=job.id).delete()
    with pytest.raises(ReadOnlyError):
        RefBuildJob.objects.bulk_create([row])
    with pytest.raises(ReadOnlyError):
        RefBuildJob.objects.raw("SELECT * FROM km_build_jobs")
    leased = RefBuildJob(tenant_id="notch", id="x", course_id="CT02", owner_id=staff, locale="en",
                         status="processing", request_key="r", documents=[])
    with pytest.raises(ReadOnlyError):
        leased.save(force_insert=True)


def test_cancel_changes_only_status(staff):
    job = make_job(staff, "k-only")
    sql("UPDATE km_build_jobs SET failures=2, lease_token='t', next_attempt=now()+interval '1 hour' WHERE id=%s", [job.id])
    columns = "documents, failures, lease_token, next_attempt, updated_at"
    before = sql(f"SELECT {columns} FROM km_build_jobs WHERE id=%s", [job.id])
    BuildJobRepository().cancel("CT02", job.id)
    after = sql(f"SELECT {columns}, status FROM km_build_jobs WHERE id=%s", [job.id])
    assert after[0][:5] == before[0] and after[0][5] == "cancelled"


def test_material_version_bytes_column_is_deferred_and_read_only(tenant_ctx):
    sql("INSERT INTO material_versions(tenant_id,id,course_id,source_key,title,role,hash,bytes) "
        "VALUES ('notch','mvb','CT02','L-b','T','instructor','hb',%s)", [b"PDFDATA"])
    row = RefMaterialVersion.objects.get(id="mvb")
    assert "bytes" in row.get_deferred_fields()
    assert bytes(row.bytes) == b"PDFDATA"
    with pytest.raises(ReadOnlyError):
        row.save()


@pytest.mark.parametrize("model", ALL_MODELS, ids=lambda m: m.__name__)
def test_model_columns_match_reference_sql(tenant_ctx, model):
    rows = sql("SELECT column_name, is_nullable FROM information_schema.columns "
               "WHERE table_schema = current_schema() AND table_name = %s", [model._meta.db_table])
    actual = {name: nullable == "YES" for name, nullable in rows}
    mapped = {f.column: f.null for f in model._meta.concrete_fields}
    assert set(mapped) == set(actual)
    pk = model._meta.pk
    pk_columns = {f.column for f in pk.fields} if hasattr(pk, "fields") else {pk.column}
    assert {c: n for c, n in mapped.items() if c not in pk_columns} == {c: n for c, n in actual.items() if c not in pk_columns}


@pytest.mark.parametrize("model", ALL_MODELS, ids=lambda m: m.__name__)
def test_raw_is_refused_on_every_queryset(tenant_ctx, model):
    statement = "UPDATE users SET name = name RETURNING *"
    querysets = [model.objects.all(), model._base_manager.all(), model.objects.filter(pk__isnull=False)]         if model._meta.db_table != "policy_versions" else [model.objects.all(), model._base_manager.all()]
    for queryset in querysets:
        with pytest.raises(ReadOnlyError):
            queryset.raw(statement)


def test_update_through_queryset_raw_is_refused(tenant_ctx):
    sql("INSERT INTO users(tenant_id,id,name) VALUES ('notch','t02-qraw','{}'::jsonb)")
    with pytest.raises(ReadOnlyError):
        list(RefUser.objects.all().raw("UPDATE users SET name = '[]'::jsonb WHERE id = 't02-qraw' RETURNING *"))
    assert sql("SELECT name::text FROM users WHERE id='t02-qraw'")[0][0] == "{}"


def job_row(staff, **changes):
    values = dict(tenant_id="notch", id="direct-job", course_id="CT02", owner_id=staff, locale="en",
                  status="queued", request_key="direct", documents=[])
    return RefBuildJob(**{**values, **changes})


INSERT_FIELDS = ["tenant_id", "id", "course_id", "owner_id", "locale", "status", "request_key", "documents"]


def test_build_job_insert_bypasses_are_closed(staff):
    leased = job_row(staff, status="completed", lease_token="t", failures=3)
    for manager in (RefBuildJob.objects, RefBuildJob._base_manager):
        with pytest.raises(ReadOnlyError):
            manager.all()._insert([leased], INSERT_FIELDS)
        with repository_insert("km_build_jobs"), pytest.raises(ReadOnlyError):
            manager.all()._insert([leased], INSERT_FIELDS)
        with pytest.raises(ReadOnlyError):  # fresh row, but not through the repository
            manager.all()._insert([job_row(staff)], INSERT_FIELDS)
    with pytest.raises(ReadOnlyError):
        job_row(staff).save(force_insert=True)
    with repository_insert("km_build_jobs"), pytest.raises(ReadOnlyError):
        leased.save(force_insert=True)
    with repository_insert("records"), pytest.raises(ReadOnlyError):  # the records permit is not a job permit
        job_row(staff).save(force_insert=True)
    assert sql("SELECT count(*) FROM km_build_jobs WHERE id='direct-job'")[0][0] == 0


def test_record_permit_does_not_open_build_jobs_and_vice_versa(tenant_ctx):
    row = RefRecord(tenant_id="notch", id="cross", kind="item", course_id="CT02", data={})
    with repository_insert("km_build_jobs"), pytest.raises(ReadOnlyError):
        row.save(force_insert=True)


def test_repository_enqueue_still_inserts(staff):
    assert make_job(staff, "gated-ok").status == "queued"
