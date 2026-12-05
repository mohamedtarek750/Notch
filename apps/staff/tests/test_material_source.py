import uuid
from types import SimpleNamespace

import pytest

from apps.core.middleware import tenant_context
from apps.reference.models import RefCourseAccess, RefMembership
from apps.staff import uploads

from .test_api import ROOT, client

pytestmark = pytest.mark.django_db
PDF = b"%PDF-1.7\nlecture source\n"
MATERIALS = ROOT + "courses/C1/materials"


@pytest.fixture
def sources(settings, tmp_path, monkeypatch):
    settings.MATERIAL_UPLOAD_DIR = tmp_path
    original, removed, text, duplicate, legacy_duplicate = [
        str(uuid.uuid4()) for _ in range(5)
    ]
    for upload_id, content in (
        (original, PDF),
        (text, b"plain text"),
        (duplicate, b"%PDF-copy"),
    ):
        (tmp_path / upload_id).write_bytes(content)

    def version(material_id, upload_id):
        return {
            "id": material_id,
            "upload_id": upload_id,
            "source_key": material_id,
            "title": material_id,
            "status": "pending",
            "page_count": 1,
            "role": "instructor",
            "current_version": True,
            "pages": [],
        }

    def job(upload_id, material_id):
        return SimpleNamespace(
            payload={"upload_id": upload_id, "title": "Copy", "kind": "lecture"},
            status="completed",
            result={
                "material_version_id": None,
                "duplicate_of": material_id,
                "pages": 1,
                "chunks": 0,
                "ocr_pages_needed": [],
            },
        )

    versions = {
        "C1": [
            version("original", original),
            version("missing", removed),
            version("text", text),
            version("legacy", None),
        ],
        "C2": [version("other-course", original)],
    }
    jobs = [job(duplicate, "original"), job(legacy_duplicate, "legacy")]
    monkeypatch.setattr(
        uploads, "material_versions", lambda course, **kwargs: versions[course]
    )
    monkeypatch.setattr(
        uploads, "import_jobs", lambda course: jobs if course == "C1" else []
    )
    return SimpleNamespace(
        original=original,
        duplicate=duplicate,
        legacy_duplicate=legacy_duplicate,
        versions=versions,
        root=tmp_path,
    )


@pytest.mark.parametrize(
    "role,expected",
    [
        (None, 401),
        ("instructor", 200),
        ("reviewer", 200),
        ("assigned", 404),
        ("advisor", 404),
        ("other_instructor", 404),
    ],
)
def test_material_source_role_matrix(actors, sources, role, expected):
    response = client(actors.get(role)).get(f"{MATERIALS}/original/source")
    assert response.status_code == expected
    response.close()


def test_material_source_head_reports_pdf_without_streaming_body(actors, sources):
    response = client(actors["reviewer"]).head(f"{MATERIALS}/original/source")
    assert response.status_code == 200
    assert response["Content-Type"] == "application/pdf"
    assert response["Content-Length"] == str(len(PDF))
    assert b"".join(response.streaming_content) == b""
    response.close()


def test_material_source_requires_review_capability_and_active_membership(
    actors, sources
):
    with tenant_context():
        RefCourseAccess.objects.filter(user_id="instructor", course_id="C1").update(
            can_review=False
        )
        RefMembership.objects.filter(user_id="reviewer").update(active=False)
    api = client(actors["instructor"])
    assert api.get(f"{MATERIALS}/original/source").status_code == 404
    assert "source" not in api.get(MATERIALS).data["items"][0]
    assert (
        client(actors["reviewer"]).get(f"{MATERIALS}/original/source").status_code
        == 404
    )


@pytest.mark.parametrize("identity", ["original", "upload", "duplicate"])
def test_material_source_uses_original_bytes_and_inline_headers(
    actors, sources, identity
):
    material_id = {"upload": sources.original, "duplicate": sources.duplicate}.get(
        identity, identity
    )
    response = client(actors["reviewer"]).get(f"{MATERIALS}/{material_id}/source")
    assert response.status_code == 200
    assert b"".join(response.streaming_content) == PDF
    assert response["Content-Type"] == "application/pdf"
    assert response["Content-Disposition"] == "inline"
    assert response["X-Content-Type-Options"] == "nosniff"
    assert response["Cache-Control"] == "private, no-store"
    assert response["Content-Security-Policy"] == "sandbox"
    assert response["Accept-Ranges"] == "bytes"
    assert response["X-Frame-Options"] == "SAMEORIGIN"


@pytest.mark.parametrize(
    "range_header,first,last",
    [
        ("bytes=0-4", 0, 4),
        ("bytes=5-", 5, len(PDF) - 1),
        ("bytes=-4", len(PDF) - 4, len(PDF) - 1),
    ],
)
def test_material_source_ranges(actors, sources, range_header, first, last):
    response = client(actors["instructor"]).get(
        f"{MATERIALS}/original/source", headers={"Range": range_header}
    )
    assert response.status_code == 206
    assert response["Content-Range"] == f"bytes {first}-{last}/{len(PDF)}"
    assert int(response["Content-Length"]) == last - first + 1
    assert b"".join(response.streaming_content) == PDF[first : last + 1]


def test_material_source_unsatisfiable_range(actors, sources):
    response = client(actors["instructor"]).get(
        f"{MATERIALS}/original/source", headers={"Range": "bytes=999-"}
    )
    assert response.status_code == 416
    assert response["Content-Range"] == f"bytes */{len(PDF)}"


def test_material_source_availability(actors, sources):
    api = client(actors["reviewer"])
    rows = {row["id"]: row for row in api.get(MATERIALS).data["items"]}
    assert rows["original"]["source"] == {
        "available": True,
        "content_type": "application/pdf",
        "reason": None,
    }
    for material_id, reason in (
        ("legacy", "not_stored"),
        ("missing", "removed"),
        ("text", "not_pdf"),
    ):
        assert rows[material_id]["source"] == {
            "available": False,
            "content_type": None,
            "reason": reason,
        }
        assert api.get(f"{MATERIALS}/{material_id}/source").status_code == 404
    assert api.get(f"{MATERIALS}/{sources.legacy_duplicate}/source").status_code == 404
    (sources.root / sources.original).unlink()
    rows = {row["upload_id"]: row for row in api.get(MATERIALS).data["items"]}
    assert rows[sources.duplicate]["source"]["reason"] == "not_stored"
    assert api.get(f"{MATERIALS}/{sources.duplicate}/source").status_code == 404


def test_material_source_only_checks_the_requested_list_page(
    actors, sources, monkeypatch
):
    from pathlib import Path

    open_path = Path.open
    checked = []

    def record_open(path, *args, **kwargs):
        if path.parent == sources.root:
            checked.append(path.name)
        return open_path(path, *args, **kwargs)

    monkeypatch.setattr(Path, "open", record_open)
    response = client(actors["reviewer"]).get(MATERIALS, {"limit": 1})
    assert response.status_code == 200
    assert len(checked) <= 1


def test_material_source_lookup_cannot_escape_course_or_upload_root(actors, sources):
    outside = sources.root.parent / "outside.pdf"
    outside.write_bytes(PDF)
    sources.versions["C1"][0]["upload_id"] = "../outside.pdf"
    api = client(actors["reviewer"])
    for material_id in ("other-course", "original", "..%2Foutside.pdf"):
        assert api.get(f"{MATERIALS}/{material_id}/source").status_code == 404


def test_material_source_does_not_follow_symlinks(actors, sources):
    outside = sources.root.parent / "outside.pdf"
    outside.write_bytes(PDF)
    path = sources.root / sources.original
    path.unlink()
    try:
        path.symlink_to(outside)
    except OSError as error:
        if getattr(error, "winerror", None) != 1314:
            raise
        pytest.skip("Windows account cannot create file symlinks")
    assert (
        client(actors["reviewer"]).get(f"{MATERIALS}/original/source").status_code
        == 404
    )
