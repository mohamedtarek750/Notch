import hashlib

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.staff.uploads import AUTO_RIGHTS_REFERENCE

from .test_api import ROOT, client

pytestmark = pytest.mark.django_db


@pytest.fixture
def upload_settings(settings, tmp_path):
    settings.MATERIAL_UPLOAD_DIR = str(tmp_path)
    settings.MAX_UPLOAD_BYTES = 16
    return tmp_path


def upload_data(content=b"plain text", *, name="lecture.txt", content_type="text/plain"):
    return {
        "file": SimpleUploadedFile(name, content, content_type=content_type),
        "kind": "lecture",
        "title": "Lecture",
    }


@pytest.mark.parametrize(
    "role,expected",
    [
        (None, 401),
        ("instructor", 201),
        ("reviewer", 201),
        ("other_instructor", 404),
        ("advisor", 404),
        ("assigned", 404),
    ],
)
def test_upload_role_matrix(actors, upload_settings, monkeypatch, role, expected):
    monkeypatch.setattr("apps.staff.uploads.enqueue_material", lambda **kwargs: None)
    response = client(actors.get(role)).post(
        ROOT + "courses/C1/materials", upload_data(), format="multipart"
    )
    assert response.status_code == expected, response.data
    if expected == 201:
        assert response.data["status"] == "processing"
        assert "job_id" not in response.data
    else:
        assert not list(upload_settings.iterdir())


def test_upload_stores_bytes_and_enqueues_hash_without_parsing(
    actors, upload_settings, monkeypatch
):
    captured = []
    monkeypatch.setattr(
        "apps.staff.uploads.enqueue_material", lambda **kwargs: captured.append(kwargs)
    )
    response = client(actors["reviewer"]).post(
        ROOT + "courses/C1/materials", upload_data(), format="multipart"
    )
    assert response.status_code == 201 and response.data["status"] == "processing"
    assert response.data["file_name"] == "lecture.txt"
    files = list(upload_settings.iterdir())
    assert len(files) == 1 and files[0].read_bytes() == b"plain text"
    assert "plain text" not in str(captured)
    assert captured[0]["payload"]["sha256"] == hashlib.sha256(b"plain text").hexdigest()
    assert captured[0]["payload"]["size_bytes"] == 10
    assert files[0].name == captured[0]["payload"]["upload_id"]


def test_controlled_upload_requires_explicit_rights_before_staging(
    actors, upload_settings, monkeypatch
):
    monkeypatch.setenv("NOTCH_REQUIRE_MATERIAL_REVIEW", "1")
    captured = []
    monkeypatch.setattr(
        "apps.staff.uploads.enqueue_material", lambda **kwargs: captured.append(kwargs)
    )
    denied = client(actors["reviewer"]).post(
        ROOT + "courses/C1/materials", upload_data(), format="multipart"
    )
    assert denied.status_code == 400
    assert captured == []
    assert not list(upload_settings.iterdir())
    allowed = client(actors["reviewer"]).post(
        ROOT + "courses/C1/materials",
        {**upload_data(), "rights_confirmed": "true", "rights_reference": "Instructor-approved local test source"},
        format="multipart",
    )
    assert allowed.status_code == 201
    assert captured[0]["payload"]["rights_confirmed"] is True
    assert captured[0]["payload"]["rights_reference"] == "Instructor-approved local test source"


@pytest.mark.parametrize(
    "data,expected",
    [
        (upload_data(b"x" * 17), 413),
        ({**upload_data(), "rights_confirmed": "true"}, 400),
        ({**upload_data(), "rights_reference": "Owned"}, 400),
        (upload_data(name="slides.docx", content_type="application/octet-stream"), 400),
        (upload_data(name="slides.pptx", content_type="application/vnd.ms-powerpoint"), 400),
    ],
)
def test_upload_limits_leave_no_file_or_job(
    actors, upload_settings, monkeypatch, data, expected
):
    def unexpected(**kwargs):
        pytest.fail("Invalid uploads must not enqueue jobs")

    monkeypatch.setattr("apps.staff.uploads.enqueue_material", unexpected)
    response = client(actors["instructor"]).post(
        ROOT + "courses/C1/materials", data, format="multipart"
    )
    assert response.status_code == expected
    assert not list(upload_settings.iterdir())


@pytest.mark.parametrize(
    "name,sent,stored",
    [
        ("notes.md", "application/octet-stream", "text/markdown"),
        ("notes.markdown", "", "text/markdown"),
        ("notes.txt", "application/octet-stream", "text/plain"),
        ("Lecture.PDF", "application/octet-stream", "application/pdf"),
        ("notes.md", "text/markdown", "text/markdown"),
    ],
)
def test_upload_without_rights_fields_fills_them_and_reads_type_from_extension(
    actors, upload_settings, monkeypatch, name, sent, stored
):
    captured = []
    monkeypatch.setattr(
        "apps.staff.uploads.enqueue_material", lambda **kwargs: captured.append(kwargs)
    )
    response = client(actors["instructor"]).post(
        ROOT + "courses/C1/materials",
        {**upload_data(name=name, content_type=sent), "kind": "umbrella"},
        format="multipart",
    )
    assert response.status_code == 201
    payload = captured[0]["payload"]
    assert payload["content_type"] == stored
    assert payload["rights_confirmed"] is True
    assert payload["rights_reference"] == AUTO_RIGHTS_REFERENCE


def test_failed_enqueue_removes_upload_file(actors, upload_settings, monkeypatch):
    def unavailable(**kwargs):
        raise RuntimeError("Queue unavailable")

    monkeypatch.setattr("apps.staff.uploads.enqueue_material", unavailable)
    with pytest.raises(RuntimeError, match="Queue unavailable"):
        client(actors["instructor"]).post(
            ROOT + "courses/C1/materials", upload_data(), format="multipart"
        )
    assert not list(upload_settings.iterdir())


@pytest.mark.parametrize("locale,expected", [(None, "en"), ("ar", "ar"), ("bad", None)])
def test_upload_locale_and_metadata(
    actors, upload_settings, monkeypatch, locale, expected
):
    captured = []
    monkeypatch.setattr(
        "apps.staff.uploads.enqueue_material", lambda **kwargs: captured.append(kwargs)
    )
    data = {
        **upload_data(),
        "source_key": "UMBRELLA-012345ABCDEF",
        "revision_of": "version:1",
    }
    if locale is not None:
        data["locale"] = locale
    response = client(actors["reviewer"]).post(
        ROOT + "courses/C1/materials", data, format="multipart"
    )
    if expected is None:
        assert response.status_code == 400 and not captured
        return
    assert response.status_code == 201 and len(captured) == 1
    payload = captured[0]["payload"]
    assert payload["locale"] == expected
    for key in ("source_key", "revision_of", "kind", "title"):
        assert payload[key] == data[key]
    assert payload["rights_confirmed"] is True
    assert payload["rights_reference"] == AUTO_RIGHTS_REFERENCE
    assert (
        captured[0]["requested_by"] == "reviewer" and captured[0]["course_id"] == "C1"
    )
    assert response.data["upload_id"] == response.data["id"] == payload["upload_id"]


def test_material_list_merges_processing_ready_failed_and_legacy(actors, monkeypatch):
    import uuid
    from types import SimpleNamespace

    from apps.staff import uploads

    ready_id, processing_id, failed_id = [str(uuid.uuid4()) for _ in range(3)]

    def job(upload_id, status, result=None, error_code=None):
        return SimpleNamespace(
            payload={"upload_id": upload_id, "title": "Lecture", "kind": "lecture"},
            status=status,
            result=result,
            error_code=error_code,
        )

    result = {
        "material_version_id": "version:1",
        "duplicate_of": None,
        "pages": 1,
        "chunks": 1,
        "ocr_pages_needed": [],
    }
    monkeypatch.setattr(
        uploads,
        "import_jobs",
        lambda course_id: [
            job(processing_id, "processing"),
            job(ready_id, "completed", result),
            job(failed_id, "failed", error_code="parse_failed"),
        ],
    )

    def version(id):
        return {
            "id": id,
            "upload_id": None,
            "source_key": "source:1",
            "title": "Lecture",
            "role": "instructor",
            "status": "pending",
            "page_count": 1,
            "current_version": True,
            "pages": [],
        }

    monkeypatch.setattr(
        uploads,
        "material_versions",
        lambda course_id: [version("version:1"), version("legacy:1")],
    )
    response = client(actors["reviewer"]).get(ROOT + "courses/C1/materials")
    assert response.status_code == 200
    rows = {row["upload_id"]: row for row in response.data["items"]}
    assert len(rows) == 4
    assert rows[processing_id]["status"] == "processing"
    assert (
        rows[failed_id]["status"] == "failed"
        and rows[failed_id]["error_code"] == "parse_failed"
    )
    assert rows[ready_id]["id"] == "version:1" and rows[ready_id]["status"] == "pending"
    assert rows[None]["id"] == "legacy:1"


def test_material_list_refuses_invalid_engine_result(actors, monkeypatch):
    import uuid
    from types import SimpleNamespace

    from apps.staff import uploads

    monkeypatch.setattr(
        uploads,
        "import_jobs",
        lambda course_id: [
            SimpleNamespace(
                payload={
                    "upload_id": str(uuid.uuid4()),
                    "title": "Lecture",
                    "kind": "lecture",
                },
                status="completed",
                result={"answer": "Do not expose"},
                error_code=None,
            )
        ],
    )
    monkeypatch.setattr(uploads, "material_versions", lambda course_id: [])
    response = client(actors["reviewer"]).get(ROOT + "courses/C1/materials")
    assert response.status_code == 200
    assert response.data["items"][0]["status"] == "failed"
    assert "Do not expose" not in str(response.data)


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
def test_materials_list_role_matrix(actors, monkeypatch, role, expected):
    monkeypatch.setattr("apps.staff.uploads.import_jobs", lambda course_id: [])
    response = client(actors.get(role)).get(ROOT + "courses/C1/materials")
    assert response.status_code == expected


def test_material_upload_csrf(actors, upload_settings):
    response = client(actors["instructor"], csrf=True).post(
        ROOT + "courses/C1/materials", upload_data(), format="multipart"
    )
    assert response.status_code == 403 and not list(upload_settings.iterdir())


def test_material_upload_is_audited(actors, upload_settings, monkeypatch):
    from apps.accounts.models import AuditEvent

    monkeypatch.setattr("apps.staff.uploads.enqueue_material", lambda **kwargs: None)
    response = client(actors["reviewer"]).post(
        ROOT + "courses/C1/materials", upload_data(), format="multipart"
    )
    row = AuditEvent.objects.get()
    assert (
        row.entity_id == response.data["upload_id"]
        and row.entity == "material"
        and row.actor == actors["reviewer"]
    )


def test_material_list_duplicate_uploads_keep_distinct_upload_ids(actors, monkeypatch):
    import uuid
    from types import SimpleNamespace

    from apps.staff import uploads

    upload_ids = [str(uuid.uuid4()), str(uuid.uuid4())]
    result = {
        "material_version_id": None,
        "duplicate_of": "existing:1",
        "pages": 1,
        "chunks": 1,
        "ocr_pages_needed": [],
    }
    jobs = [
        SimpleNamespace(
            payload={
                "upload_id": value,
                "title": "Copy of lecture",
                "kind": "lecture",
                "file_name": "Copy of lecture.pdf",
            },
            status="completed",
            result=result,
        )
        for value in upload_ids
    ]
    monkeypatch.setattr(uploads, "import_jobs", lambda course_id: jobs)
    monkeypatch.setattr(
        uploads,
        "material_versions",
        lambda course_id: [
            {
                "id": "existing:1",
                "upload_id": None,
                "source_key": "source:1",
                "title": "Lecture",
                "role": "instructor",
                "status": "approved",
                "page_count": 1,
                "current_version": True,
                "pages": [],
            }
        ],
    )
    rows = client(actors["reviewer"]).get(ROOT + "courses/C1/materials").data["items"]
    assert len(rows) == 2 and {row["upload_id"] for row in rows} == set(upload_ids)
    assert {row["id"] for row in rows} == {"existing:1"}
    assert {row["duplicate_of"] for row in rows} == {"existing:1"}
    assert {row["file_name"] for row in rows} == {"Copy of lecture.pdf"}
    assert {row["title"] for row in rows} == {"Lecture"}


def test_enqueue_adapter_uses_d33_interface(monkeypatch):
    import sys
    from types import ModuleType

    from apps.staff.uploads import enqueue_material

    service = ModuleType("apps.jobs.service")
    captured = []
    service.enqueue = lambda **kwargs: captured.append(kwargs)
    monkeypatch.setitem(sys.modules, "apps.jobs.service", service)
    values = {
        "kind": "material_import",
        "course_id": "C1",
        "requested_by": "instructor",
        "payload": {},
        "idempotency_key": "material:1",
    }
    enqueue_material(**values)
    assert captured == [values]


def test_material_result_types_are_not_coerced():
    from apps.staff.serializers import MaterialImportResult

    result = {
        "material_version_id": "version:1",
        "duplicate_of": None,
        "pages": 1,
        "chunks": 1,
        "ocr_pages_needed": [],
    }
    assert MaterialImportResult(data=result).is_valid()
    for patch in (
        {"pages": "1"},
        {"chunks": True},
        {"material_version_id": 5},
        {"ocr_pages_needed": ["1"]},
    ):
        assert not MaterialImportResult(data={**result, **patch}).is_valid()
