"""Stream a verified PDF, optionally bounded by a single HTTP byte range."""

import os
import re

from django.http import FileResponse, Http404, HttpResponse

from .upload_storage import open_original_pdf

BYTE_RANGE = re.compile(r"bytes=([0-9]*)-([0-9]*)", re.IGNORECASE)


def _read_range(file, start, length):
    file.seek(start)
    while length:
        block = file.read(min(length, 64 * 1024))
        if not block:
            break
        yield block
        length -= len(block)


def _byte_range(header, size):
    # Fall back to a full response for unsupported units, malformed or multiple ranges.
    match = BYTE_RANGE.fullmatch(header or "")
    if not match or not any(match.groups()):
        return None
    first, last = match.groups()

    # Saturating values above the file size also bounds the integer conversion.
    def position(digits):
        digits = digits.lstrip("0")
        return size + 1 if len(digits) > len(str(size)) else int(digits or "0")

    if not first:
        return max(0, size - position(last)), size - 1
    return position(first), min(position(last), size - 1) if last else size - 1


def original_pdf_response(upload_id, range_header):
    file, _ = open_original_pdf(upload_id)
    if file is None:
        raise Http404
    size = os.fstat(file.fileno()).st_size
    selected = _byte_range(range_header, size)
    if selected is not None and selected[0] > selected[1]:
        file.close()
        return HttpResponse(
            status=416,
            headers={
                "Content-Range": f"bytes */{size}",
                "Accept-Ranges": "bytes",
                "Cache-Control": "private, no-store",
            },
        )

    response = FileResponse(file, content_type="application/pdf")
    if selected is not None:
        start, end = selected
        length = end - start + 1
        # Replacing the iterator disables the WSGI full-file wrapper for this response.
        response.streaming_content = _read_range(file, start, length)
        response.status_code = 206
        response["Content-Range"] = f"bytes {start}-{end}/{size}"
        response["Content-Length"] = str(length)
    response["Accept-Ranges"] = "bytes"
    response["Content-Disposition"] = "inline"
    response["X-Content-Type-Options"] = "nosniff"
    response["Cache-Control"] = "private, no-store"
    response["Content-Security-Policy"] = "sandbox"
    response["X-Frame-Options"] = "SAMEORIGIN"
    return response
