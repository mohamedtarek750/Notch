"""Material intake delegates all parsing to the D33 queue interface."""

import re
import os
import uuid
from collections import defaultdict

from django.db import transaction
from rest_framework.exceptions import APIException, ValidationError

from apps.accounts.services import audit
from apps.learning.lectures import DEFAULT_SESSION_TYPE, session_type
from apps.reference.models import RefEvidenceChunk, RefMaterialVersion

from .models import MaterialOrder
from .serializers import MaterialImportResult
from .services import require_course
from .upload_storage import (
    canonical_upload_id,
    open_original_pdf,
    store_upload,
)

# Upload rights are no longer asked of the instructor. The importer still needs a
# reference, so the backend records that nobody confirmed it.
AUTO_RIGHTS_REFERENCE = "auto-filled, not confirmed by a person"


class LectureNumberPending(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "A new lecture can be numbered once its import has completed."


def enqueue_material(**kwargs):
    from apps.jobs.service import enqueue

    return enqueue(**kwargs)


def import_jobs(course_id):
    from apps.jobs.models import EngineJob

    return (
        EngineJob.objects.filter(kind="material_import", course_id=course_id)
        .only("payload", "status", "result", "error_code")
        .order_by("-created_at", "-id")
    )


def processing_material(payload):
    return {
        "id": payload["upload_id"],
        "upload_id": payload["upload_id"],
        "source_key": payload.get("source_key") or "",
        "title": payload["title"],
        "file_name": payload.get("file_name"),
        "role": "umbrella" if payload["kind"] == "umbrella" else "instructor",
        "session_type": (payload.get("session_type") or DEFAULT_SESSION_TYPE) if payload["kind"] == "lecture" else None,
        "status": "processing",
        "error_code": None,
        "page_count": 0,
        "current_version": False,
        "pages": [],
    }


def inherited_session_type(course_id, revision_of):
    """A revision keeps the session type of the lecture it replaces; anything else is a lecture."""
    if not revision_of:
        return DEFAULT_SESSION_TYPE
    metadata = (
        RefMaterialVersion.objects.filter(course_id=course_id, id=revision_of, role="instructor")
        .values_list("metadata", flat=True)
        .first()
    )
    return session_type(metadata)


@transaction.atomic
def create_upload(account, course_id, data):
    require_course(account, course_id, review=True)
    controlled_review = os.environ.get("NOTCH_REQUIRE_MATERIAL_REVIEW") == "1"
    if controlled_review and (
        data.get("rights_confirmed") is not True
        or len((data.get("rights_reference") or "").strip()) < 5
    ):
        raise ValidationError({"rights_confirmed": "Explicit source-use confirmation and reference are required."})
    # D46 gap: the engine derives a new lecture's source_key, so the number
    # cannot be stored before the import completes; a revision keeps its own.
    if data.get("lecture_number") is not None and not data.get("revision_of"):
        raise LectureNumberPending()
    if data["kind"] == "lecture" and not data.get("session_type"):
        data = {**data, "session_type": inherited_session_type(course_id, data.get("revision_of"))}
    upload_id = str(uuid.uuid4())
    upload = data["file"]
    path, digest, size = store_upload(upload, upload_id)
    try:
        payload = {
            key: value
            for key, value in data.items()
            if key not in {"file", "lecture_number"}
        }
        payload.update(
            upload_id=upload_id,
            course_id=course_id,
            rights_confirmed=data.get("rights_confirmed") is True if controlled_review else True,
            rights_reference=data.get("rights_reference", "") if controlled_review else AUTO_RIGHTS_REFERENCE,
            file_name=upload.name,
            content_type=upload.content_type,
            sha256=digest,
            size_bytes=size,
        )
        enqueue_material(
            kind="material_import",
            course_id=course_id,
            requested_by=account.ref_user_id,
            payload=payload,
            idempotency_key="material:" + upload_id,
        )
        audit(account, "staff.material_uploaded", "material", upload_id)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    row = processing_material(payload)
    original = (
        RefMaterialVersion.objects.filter(
            course_id=course_id, id=payload["revision_of"], role="instructor"
        )
        .values("source_key")
        .first()
        if payload.get("revision_of")
        else None
    )
    if original is not None:
        row["_order_source"] = original["source_key"]
    return with_lecture_numbers(course_id, [row])[0]


def material_versions(course_id, *, include_pages=True):
    pages = defaultdict(list)
    if include_pages:
        for row in (
            RefEvidenceChunk.objects.filter(course_id=course_id, page__isnull=False)
            .order_by("page", "id")
            .values("version_id", "id", "page", "status")
        ):
            pages[row["version_id"]].append(
                {key: row[key] for key in ("id", "page", "status")}
            )
    result = []
    for row in RefMaterialVersion.objects.filter(course_id=course_id).values(
        "id",
        "source_key",
        "title",
        "role",
        "status",
        "page_count",
        "current_version",
        "metadata",
    ):
        metadata = row.pop("metadata") or {}
        upload_id = metadata.get("upload_id")
        result.append(
            {
                **row,
                "session_type": session_type(metadata) if row["role"] == "instructor" else None,
                "upload_id": upload_id if isinstance(upload_id, str) else None,
                "error_code": None,
                "page_count": row["page_count"] or 0,
                "pages": pages[row["id"]],
            }
        )
    return result


def _failure(row, code):
    return {
        **row,
        "status": "failed",
        "error_code": code
        if isinstance(code, str) and re.fullmatch(r"[a-z][a-z0-9_]{0,79}", code)
        else "invalid_engine_result",
    }


def list_materials(course_id):
    return with_lecture_numbers(
        course_id, _material_rows(course_id, material_versions(course_id))
    )


def order_source(row):
    """The source_key that carries a lecture number (D46); None if unknown."""
    if row["role"] != "instructor":
        return None
    return row.get("_order_source") or row["source_key"] or None


def with_lecture_numbers(course_id, rows):
    numbers = dict(
        MaterialOrder.objects.filter(course_id=course_id).values_list(
            "source_key", "lecture_number"
        )
    )
    for row in rows:
        row["lecture_number"] = numbers.get(order_source(row))
    return rows


def _material_rows(course_id, material_rows):
    versions = {row["id"]: row for row in material_rows}
    uploads, linked = {}, set()
    for job in import_jobs(course_id):
        payload = job.payload or {}
        upload_id = canonical_upload_id(payload.get("upload_id"))
        if upload_id is None:
            continue
        if upload_id in uploads or job.status == "cancelled":
            continue
        row = processing_material(payload)
        original = versions.get(payload.get("revision_of"))
        if original is not None and original["role"] == "instructor":
            row["_order_source"] = original["source_key"]
        if job.status == "completed":
            validation = MaterialImportResult(data=job.result)
            if validation.is_valid():
                result = validation.validated_data
                version_id = result["material_version_id"] or result["duplicate_of"]
                if version_id in versions:
                    row = {
                        **versions[version_id],
                        "upload_id": upload_id,
                        "file_name": payload.get("file_name"),
                    }
                    linked.add(version_id)
                else:
                    row = _failure(row, "invalid_engine_result")
                if result["duplicate_of"] and version_id in versions:
                    row["duplicate_of"] = result["duplicate_of"]
                    row["_duplicate_source"] = versions.get(version_id, {}).get(
                        "upload_id"
                    )
            else:
                row = _failure(row, "invalid_engine_result")
        elif job.status == "failed":
            row = _failure(row, job.error_code)
        uploads[upload_id] = row
    rows = list(uploads.values()) + [
        row
        for version_id, row in versions.items()
        if version_id not in linked and row["upload_id"] not in uploads
    ]
    return sorted(
        rows, key=lambda row: (row["source_key"], row["upload_id"] or row["id"])
    )


def serialize_material(row, *, include_source=True, checked=None):
    material = {**row}
    material.pop("_order_source", None)
    duplicate = "_duplicate_source" in material
    upload_id = material.pop("_duplicate_source", material["upload_id"])
    if include_source:
        checked = {} if checked is None else checked
        if upload_id not in checked:
            source, reason = open_original_pdf(upload_id)
            if source is not None:
                source.close()
            checked[upload_id] = reason
        reason = checked[upload_id]
        if duplicate and reason is not None:
            reason = "not_stored"
        material["source"] = {
            "available": reason is None,
            "content_type": "application/pdf" if reason is None else None,
            "reason": reason,
        }
    return material


def material_source_upload(course_id, material_id):
    versions = material_versions(course_id, include_pages=False)
    for version in versions:
        if version["id"] == material_id or version["upload_id"] == material_id:
            return version["upload_id"]
    if canonical_upload_id(material_id) is not None:
        for row in _material_rows(course_id, versions):
            if row["upload_id"] == material_id:
                return row.get("_duplicate_source", row["upload_id"])
    return None
