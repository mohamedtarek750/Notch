"""GET courses/<id>/lectures/<key>/document: the lecture's own PDF for an enrolled student."""
import uuid

import pytest
from django.utils import timezone

from apps.learning.tests.test_learning_page import COURSE, engine_rows, student  # noqa: F401
from apps.reference.models import RefMaterialVersion

pytestmark = pytest.mark.django_db
PDF = b"%PDF-1.7\nlecture one\n"


def document(key, course=COURSE):
    return f"/api/v1/courses/{course}/lectures/{key}/document"


@pytest.fixture
def lecture(settings, tmp_path, student):  # noqa: F811
    settings.MATERIAL_UPLOAD_DIR = tmp_path
    upload, superseded = str(uuid.uuid4()), str(uuid.uuid4())
    (tmp_path / upload).write_bytes(PDF)
    (tmp_path / superseded).write_bytes(b"%PDF-1.7\nold\n")
    engine_rows(
        (RefMaterialVersion, {"id": "mv-1", "course_id": COURSE, "source_key": "LEC-1", "title": "Lecture 1", "role": "instructor", "hash": "h1", "created_at": timezone.now(), "metadata": {"upload_id": upload}}),
        (RefMaterialVersion, {"id": "mv-0", "course_id": COURSE, "source_key": "LEC-1", "title": "Lecture 1", "role": "instructor", "hash": "h0", "created_at": timezone.now(), "metadata": {"upload_id": superseded}, "current_version": False}),
        (RefMaterialVersion, {"id": "mv-ref", "course_id": COURSE, "source_key": "REF-1", "title": "Reference", "role": "umbrella", "hash": "h2", "created_at": timezone.now(), "metadata": {"upload_id": upload}}),
        (RefMaterialVersion, {"id": "mv-gone", "course_id": COURSE, "source_key": "LEC-2", "title": "Lecture 2", "role": "instructor", "hash": "h3", "created_at": timezone.now(), "metadata": {"upload_id": str(uuid.uuid4())}}),
    )
    return student


def test_enrolled_student_reads_the_current_lecture_pdf(lecture):
    response = lecture.get(document("LEC-1"))
    assert response.status_code == 200
    assert response["Content-Type"] == "application/pdf"
    assert b"".join(response.streaming_content) == PDF


def test_byte_ranges_are_served(lecture):
    response = lecture.get(document("LEC-1"), HTTP_RANGE="bytes=0-3")
    assert response.status_code == 206
    assert b"".join(response.streaming_content) == b"%PDF"


@pytest.mark.parametrize("key", ["REF-1", "LEC-2", "UNKNOWN"])
def test_references_missing_files_and_unknown_lectures_are_not_found(lecture, key):
    assert lecture.get(document(key)).status_code == 404


def test_only_enrolled_students_read_lecture_files(lecture):
    assert lecture.get(document("LEC-1", course="NOT-MINE")).status_code in (403, 404)
    lecture.force_authenticate(None)
    assert lecture.get(document("LEC-1")).status_code in (401, 403)
