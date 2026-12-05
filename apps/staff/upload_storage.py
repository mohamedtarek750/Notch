"""Shared-volume upload storage and original PDF access."""

import hashlib
import os
import stat
import time
import uuid
from pathlib import Path

from django.conf import settings
from rest_framework.exceptions import APIException


class FileTooLarge(APIException):
    status_code = 413
    default_code = "file_too_large"
    default_detail = "Upload exceeds the size limit."


def store_upload(upload, upload_id):
    limit = settings.MAX_UPLOAD_BYTES
    if upload.size > limit:
        raise FileTooLarge()
    root = Path(settings.MATERIAL_UPLOAD_DIR)
    root.mkdir(mode=0o750, parents=True, exist_ok=True)
    path = root / str(upload_id)
    digest, size = hashlib.sha256(), 0
    # Exclusive creation prevents a retry/collision from overwriting another upload.
    descriptor = os.open(
        path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0), 0o640
    )
    try:
        with os.fdopen(descriptor, "wb") as target:
            for chunk in upload.chunks():
                size += len(chunk)
                if size > limit:
                    raise FileTooLarge()
                digest.update(chunk)
                target.write(chunk)
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return path, digest.hexdigest(), size


def canonical_upload_id(value):
    try:
        if str(uuid.UUID(value)) == value:
            return value
    except ValueError, TypeError, AttributeError:
        pass
    return None


def open_original_pdf(upload_id):
    """Return (file, reason); the caller owns an open file."""
    upload_id = canonical_upload_id(upload_id)
    if upload_id is None:
        return None, "not_stored"
    path = Path(settings.MATERIAL_UPLOAD_DIR) / upload_id
    try:
        if not stat.S_ISREG(path.lstat().st_mode):
            return None, "removed"
        source = path.open("rb", buffering=0)
    except FileNotFoundError, NotADirectoryError:
        return None, "removed"
    try:
        if source.read(5) == b"%PDF-":
            source.seek(0)
            return source, None
    except BaseException:
        source.close()
        raise
    source.close()
    return None, "not_pdf"


def cleanup_uploads(jobs):
    """Keep original and in-flight files. Remove unsuccessful, duplicate, and orphan files."""
    removable, kept = set(), set()
    for job in jobs:
        upload_id = canonical_upload_id((job.payload or {}).get("upload_id"))
        if upload_id is None:
            continue
        result = getattr(job, "result", None) if job.status == "completed" else None
        duplicate = (
            isinstance(result, dict)
            and result.get("duplicate_of")
            and not result.get("material_version_id")
        )
        if job.status in {"failed", "cancelled"} or duplicate:
            removable.add(upload_id)
        else:
            kept.add(upload_id)
    root = Path(settings.MATERIAL_UPLOAD_DIR)
    if not root.exists():
        return 0
    count, cutoff = 0, time.time() - 24 * 3600
    for path in root.iterdir():
        try:
            if canonical_upload_id(path.name) is None or not path.is_file():
                continue
            if path.name in kept:
                continue
            if path.name in removable or path.stat().st_mtime < cutoff:
                path.unlink(missing_ok=True)
                count += 1
        except ValueError, FileNotFoundError:
            continue
    return count
