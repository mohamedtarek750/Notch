"""Session type of instructor material (decision 1): lecture, tutorial or lab, kept in material metadata.

Django resolves the type at upload (explicit, else the revised lecture's, else lecture) and sends it
to the engine, which stores it with the upload id. Material without a valid type is a lecture.
"""

import uuid

import pytest
from django.conf import settings
from django.db.models import QuerySet
from django.utils import timezone

from apps.core.middleware import tenant_context
from apps.jobs import schema
from apps.reference.models import RefMaterialVersion

from .test_api import client
from .test_lecture_order import MATERIALS, captured, listed, materials, upload  # noqa: F401

pytestmark = pytest.mark.django_db
LAB = "LECTURE-EEEEEEEEEEEE"


@pytest.fixture
def with_lab(materials):  # noqa: F811
    with tenant_context():
        QuerySet(RefMaterialVersion).bulk_create([RefMaterialVersion(
            tenant_id=settings.NOTCH_TENANT_ID, id="mv-lab", course_id="C1", source_key=LAB, title="Lab 1",
            role="instructor", hash="h-lab", created_at=timezone.now(),
            metadata={"upload_id": str(uuid.uuid4()), "session_type": "lab"},
        )])
    return materials


def post(account, **fields):
    return client(account).post(MATERIALS, upload(**fields), format="multipart")


def test_new_lecture_file_is_a_lecture_unless_another_type_is_chosen(with_lab, captured):  # noqa: F811
    instructor = with_lab["instructor"]
    response = post(instructor)
    assert response.status_code == 201 and response.data["session_type"] == "lecture"
    assert captured[-1]["payload"]["session_type"] == "lecture"
    response = post(instructor, session_type="lab")
    assert response.status_code == 201 and response.data["session_type"] == "lab"
    assert captured[-1]["payload"]["session_type"] == "lab"


def test_revision_keeps_its_session_type_unless_changed(with_lab, captured):  # noqa: F811
    instructor = with_lab["instructor"]
    assert post(instructor, revision_of="mv-lab").status_code == 201
    assert captured[-1]["payload"]["session_type"] == "lab"
    assert post(instructor, revision_of="mv-lab", session_type="tutorial").status_code == 201
    assert captured[-1]["payload"]["session_type"] == "tutorial"
    assert post(instructor, revision_of="mv-l1").status_code == 201  # imported before session types
    assert captured[-1]["payload"]["session_type"] == "lecture"


def test_reference_files_have_no_session_type_and_unknown_types_are_rejected(with_lab, captured):  # noqa: F811
    instructor = with_lab["instructor"]
    response = post(instructor, kind="umbrella", session_type="lab")
    assert response.status_code == 400
    assert response.data["error"]["details"] == {"session_type": ["invalid"]}
    response = post(instructor, session_type="seminar")
    assert response.status_code == 400 and "session_type" in response.data["error"]["details"]
    assert not captured
    response = post(instructor, kind="umbrella")
    assert response.status_code == 201 and response.data["session_type"] is None
    assert "session_type" not in captured[-1]["payload"]


def test_listing_treats_existing_material_as_lectures(with_lab):
    rows = listed(with_lab["instructor"])
    assert rows["mv-lab"]["session_type"] == "lab"
    assert rows["mv-l1"]["session_type"] == rows["mv-legacy"]["session_type"] == "lecture"
    assert rows["mv-u1"]["session_type"] is None


def test_engine_payload_schema_accepts_only_known_session_types():
    payload = {
        "upload_id": str(uuid.uuid4()), "course_id": "C1", "file_name": "lab.pdf", "content_type": "application/pdf",
        "sha256": "a" * 64, "size_bytes": 1, "locale": "en", "kind": "lecture", "title": "Lab 1",
        "revision_of": None, "source_key": None, "rights_confirmed": True, "rights_reference": None,
    }
    schema.check_payload("material_import", payload)  # queued before session types: still valid
    for kind in ("lecture", "tutorial", "lab"):
        schema.check_payload("material_import", {**payload, "session_type": kind})
    with pytest.raises(schema.SchemaError):
        schema.check_payload("material_import", {**payload, "session_type": "seminar"})
