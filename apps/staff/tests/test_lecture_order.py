"""D46 lecture numbering: nb_material_order, Material.lecture_number and PATCH."""

import uuid
from types import SimpleNamespace

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext

from apps.accounts.models import AuditEvent
from apps.core.middleware import tenant_context
from apps.staff import uploads
from apps.staff.models import MaterialOrder

from .test_api import ROOT, client

pytestmark = pytest.mark.django_db
MATERIALS = ROOT + "courses/C1/materials"
L1, L2, LEGACY = "LECTURE-AAAAAAAAAAAA", "LECTURE-BBBBBBBBBBBB", "LECTURE-CCCCCCCCCCCC"
UMBRELLA = "UMBRELLA-DDDDDDDDDDDD"


def sql(statement, params=()):
    with tenant_context(), connection.cursor() as c:
        c.execute(statement, params)


def add_version(id, source_key, *, course="C1", role="instructor", upload_id=None):
    metadata = '{"upload_id": "%s"}' % upload_id if upload_id else "{}"
    sql(
        "INSERT INTO material_versions (tenant_id, id, course_id, source_key, title, role, hash, metadata) "
        "VALUES (current_setting('app.tenant_id'), %s, %s, %s, %s, %s, %s, %s::jsonb)",
        [id, course, source_key, id, role, "h-" + id, metadata],
    )


@pytest.fixture
def materials(actors, settings, tmp_path, monkeypatch):
    settings.MATERIAL_UPLOAD_DIR = str(tmp_path)
    add_version("mv-l1", L1, upload_id=str(uuid.uuid4()))
    add_version("mv-l2", L2, upload_id=str(uuid.uuid4()))
    add_version("mv-u1", UMBRELLA, role="umbrella", upload_id=str(uuid.uuid4()))
    add_version("mv-legacy", LEGACY)
    add_version("mv-other", L1, course="C2")
    monkeypatch.setattr(uploads, "import_jobs", lambda course_id: [])
    return actors


def number(account, material_id, value, course="C1"):
    return client(account).patch(
        ROOT + f"courses/{course}/materials/{material_id}",
        {"lecture_number": value},
        format="json",
    )


def listed(account, course="C1"):
    response = client(account).get(ROOT + f"courses/{course}/materials")
    assert response.status_code == 200
    return {row["id"]: row for row in response.data["items"]}


def test_material_order_constraints():
    from apps.accounts.models import Account

    author = Account.objects.create_user("order@example.test", ref_user_id="order")
    MaterialOrder.objects.create(
        course_id="C1", source_key=L1, lecture_number=1, updated_by=author
    )
    for values in (
        {"source_key": L2, "lecture_number": 1},
        {"source_key": L1, "lecture_number": 2},
        {"source_key": L2, "lecture_number": 0},
        {"source_key": L2, "lecture_number": 201},
    ):
        with pytest.raises(IntegrityError), transaction.atomic():
            MaterialOrder.objects.create(course_id="C1", updated_by=author, **values)
    MaterialOrder.objects.create(
        course_id="C2", source_key=L1, lecture_number=1, updated_by=author
    )


def test_list_exposes_lecture_number_and_null_for_legacy_and_umbrella(materials):
    assert number(materials["instructor"], "mv-l1", 3).status_code == 200
    rows = listed(materials["instructor"])
    assert rows["mv-l1"]["lecture_number"] == 3
    assert rows["mv-l2"]["lecture_number"] is None
    assert rows["mv-legacy"]["lecture_number"] is None
    assert rows["mv-u1"]["lecture_number"] is None
    assert (
        listed(materials["other_instructor"], "C2")["mv-other"]["lecture_number"]
        is None
    )


def test_list_has_no_n_plus_one_on_lecture_numbers(materials):
    instructor = materials["instructor"]
    assert number(instructor, "mv-l1", 1).status_code == 200
    with CaptureQueriesContext(connection) as few:
        client(instructor).get(MATERIALS)
    for index in range(6):
        key = f"LECTURE-{index:012d}"
        add_version(f"mv-extra-{index}", key)
        assert number(instructor, f"mv-extra-{index}", 10 + index).status_code == 200
    with CaptureQueriesContext(connection) as many:
        rows = client(instructor).get(MATERIALS).data["items"]
    assert len(rows) == 10
    assert len(many.captured_queries) == len(few.captured_queries)


def test_patch_sets_clears_and_audits(materials):
    reviewer = materials["reviewer"]
    response = number(reviewer, "mv-l1", 4)
    assert response.status_code == 200
    assert response.data["id"] == "mv-l1" and response.data["lecture_number"] == 4
    row = MaterialOrder.objects.get(course_id="C1", source_key=L1)
    assert row.lecture_number == 4 and row.updated_by == reviewer
    audit = AuditEvent.objects.get(action="staff.material_lecture_number_set")
    assert audit.entity == "material" and audit.actor == reviewer
    assert audit.entity_id == "course:C1:material:mv-l1"
    # The same number again is idempotent.
    assert number(reviewer, "mv-l1", 4).status_code == 200
    cleared = number(reviewer, "mv-l1", None)
    assert cleared.status_code == 200 and cleared.data["lecture_number"] is None
    assert not MaterialOrder.objects.filter(course_id="C1").exists()
    assert AuditEvent.objects.filter(
        action="staff.material_lecture_number_cleared", entity="material"
    ).exists()


def test_patch_accepts_upload_id_of_ready_material(materials):
    upload_id = listed(materials["instructor"])["mv-l2"]["upload_id"]
    response = number(materials["instructor"], upload_id, 7)
    assert response.status_code == 200 and response.data["id"] == "mv-l2"
    assert response.data["lecture_number"] == 7


def test_patch_collision_is_lecture_number_taken(materials):
    assert number(materials["instructor"], "mv-l1", 2).status_code == 200
    response = number(materials["instructor"], "mv-l2", 2)
    assert response.status_code == 409
    assert response.data["error"]["code"] == "lecture_number_taken"
    assert MaterialOrder.objects.get(course_id="C1", lecture_number=2).source_key == L1
    # Another course may reuse the number.
    assert number(materials["other_instructor"], "mv-other", 2, "C2").status_code == 200


def test_patch_umbrella_is_not_a_lecture(materials):
    response = number(materials["instructor"], "mv-u1", 1)
    assert response.status_code == 409
    assert response.data["error"]["code"] == "not_a_lecture"
    assert not MaterialOrder.objects.exists()


@pytest.mark.parametrize(
    "body",
    [
        {"lecture_number": 0},
        {"lecture_number": 201},
        {"lecture_number": "x"},
        {"lecture_number": 1.5},
        {"lecture_number": True},
        {},
        {"lecture_number": 1, "title": "Renamed"},
    ],
)
def test_patch_validation(materials, body):
    response = client(materials["instructor"]).patch(
        MATERIALS + "/mv-l1", body, format="json"
    )
    assert response.status_code == 400
    assert response.data["error"]["code"] == "validation_error"


@pytest.mark.parametrize(
    "role,expected",
    [
        (None, 401),
        ("instructor", 200),
        ("reviewer", 200),
        ("other_instructor", 404),
        ("advisor", 404),
        ("assigned", 404),
    ],
)
def test_patch_role_matrix(materials, role, expected):
    assert number(materials.get(role), "mv-l1", 5).status_code == expected
    assert MaterialOrder.objects.exists() is (expected == 200)


def test_patch_hides_unknown_and_other_course_materials(materials):
    assert number(materials["instructor"], "missing", 1).status_code == 404
    assert number(materials["instructor"], "mv-other", 1).status_code == 404
    assert number(materials["other_instructor"], "mv-l1", 1, "C2").status_code == 404


def test_patch_csrf(materials):
    response = client(materials["instructor"], csrf=True).patch(
        MATERIALS + "/mv-l1", {"lecture_number": 1}, format="json"
    )
    assert response.status_code == 403


def test_revision_keeps_number(materials):
    instructor = materials["instructor"]
    assert number(instructor, "mv-l1", 6).status_code == 200
    sql("UPDATE material_versions SET current_version = false WHERE id = 'mv-l1'")
    add_version("mv-l1-r2", L1)
    rows = listed(instructor)
    assert rows["mv-l1-r2"]["lecture_number"] == 6
    assert rows["mv-l1"]["lecture_number"] == 6


def processing(monkeypatch, **payload):
    upload_id = str(uuid.uuid4())
    job = SimpleNamespace(
        payload={"upload_id": upload_id, "title": "Lecture", **payload},
        status="processing",
        result=None,
        error_code=None,
    )
    monkeypatch.setattr(uploads, "import_jobs", lambda course_id: [job])
    return upload_id


def test_processing_revision_maps_to_original_source_key(materials, monkeypatch):
    instructor = materials["instructor"]
    assert number(instructor, "mv-l1", 8).status_code == 200
    upload_id = processing(monkeypatch, kind="lecture", revision_of="mv-l1")
    assert listed(instructor)[upload_id]["lecture_number"] == 8
    response = number(instructor, upload_id, 9)
    assert response.status_code == 200 and response.data["lecture_number"] == 9
    assert MaterialOrder.objects.get(course_id="C1").source_key == L1


def test_processing_new_lecture_cannot_be_numbered_until_imported(
    materials, monkeypatch
):
    upload_id = processing(monkeypatch, kind="lecture")
    assert listed(materials["instructor"])[upload_id]["lecture_number"] is None
    response = number(materials["instructor"], upload_id, 1)
    assert response.status_code == 409 and response.data["error"]["code"] == "conflict"
    assert not MaterialOrder.objects.exists()


def test_processing_umbrella_is_not_a_lecture(materials, monkeypatch):
    upload_id = processing(monkeypatch, kind="umbrella", source_key=UMBRELLA)
    response = number(materials["instructor"], upload_id, 1)
    assert response.status_code == 409
    assert response.data["error"]["code"] == "not_a_lecture"


def upload(**fields):
    return {
        "file": SimpleUploadedFile("lecture.txt", b"text", content_type="text/plain"),
        "kind": "lecture",
        "title": "Lecture",
        **fields,
    }


@pytest.fixture
def captured(monkeypatch):
    jobs = []
    monkeypatch.setattr(
        "apps.staff.uploads.enqueue_material", lambda **kwargs: jobs.append(kwargs)
    )
    return jobs


def test_upload_revision_ignores_number_and_keeps_original(materials, captured):
    instructor = materials["instructor"]
    assert number(instructor, "mv-l1", 3).status_code == 200
    response = client(instructor).post(
        MATERIALS, upload(revision_of="mv-l1", lecture_number=9), format="multipart"
    )
    assert response.status_code == 201
    assert response.data["lecture_number"] == 3
    assert "lecture_number" not in captured[0]["payload"]
    assert MaterialOrder.objects.get(course_id="C1").lecture_number == 3


def test_upload_without_number_has_null_lecture_number(materials, captured):
    response = client(materials["instructor"]).post(
        MATERIALS, upload(), format="multipart"
    )
    assert response.status_code == 201 and response.data["lecture_number"] is None
    assert "lecture_number" not in captured[0]["payload"]


def test_upload_umbrella_with_number_is_rejected(materials, captured):
    response = client(materials["instructor"]).post(
        MATERIALS, upload(kind="umbrella", lecture_number=1), format="multipart"
    )
    assert response.status_code == 400
    assert response.data["error"]["details"] == {"lecture_number": ["invalid"]}
    assert not captured


@pytest.mark.parametrize("value", ["0", "201", "x"])
def test_upload_number_range(materials, captured, value):
    response = client(materials["instructor"]).post(
        MATERIALS, upload(lecture_number=value), format="multipart"
    )
    assert response.status_code == 400 and not captured


def test_upload_new_lecture_number_waits_for_import(materials, captured):
    """Contract gap (reported): a new lecture's source_key is derived by the engine."""
    response = client(materials["instructor"]).post(
        MATERIALS, upload(lecture_number=1), format="multipart"
    )
    assert response.status_code == 409 and response.data["error"]["code"] == "conflict"
    assert not captured and not MaterialOrder.objects.exists()
