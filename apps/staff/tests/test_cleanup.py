import os
import uuid
from types import SimpleNamespace

import pytest
from django.utils import timezone


def test_cleanup_terminal_and_old_orphans_keeps_live_uploads(settings, tmp_path):
    from apps.staff.upload_storage import cleanup_uploads

    settings.MATERIAL_UPLOAD_DIR = tmp_path
    ids = [str(uuid.uuid4()) for _ in range(8)]
    for value in ids:
        (tmp_path / value).write_bytes(b"opaque")
    old = timezone.now().timestamp() - 25 * 3600
    for value in [*ids[:4], ids[7]]:
        os.utime(tmp_path / value, (old, old))
    jobs = [
        SimpleNamespace(
            status="completed",
            payload={"upload_id": ids[0]},
            result={"material_version_id": "version:1", "duplicate_of": None},
        ),
        SimpleNamespace(
            status="completed",
            payload={"upload_id": ids[5]},
            result={"material_version_id": None, "duplicate_of": "version:1"},
        ),
        SimpleNamespace(status="cancelled", payload={"upload_id": ids[6]}),
        SimpleNamespace(
            status="completed", payload={"upload_id": ids[7]}, result=["legacy"]
        ),
        SimpleNamespace(status="processing", payload={"upload_id": ids[1]}),
        SimpleNamespace(status="failed", payload={"upload_id": ids[2]}),
    ]
    assert cleanup_uploads(jobs) == 4
    assert {p.name for p in tmp_path.iterdir()} == {ids[0], ids[1], ids[4], ids[7]}


@pytest.mark.parametrize(
    "invalid",
    ["../outside", "arbitrary-file", "00000000-0000-0000-0000-000000000000/child"],
)
def test_cleanup_never_uses_untrusted_upload_paths(settings, tmp_path, invalid):
    from apps.staff.upload_storage import cleanup_uploads

    settings.MATERIAL_UPLOAD_DIR = tmp_path
    outside = tmp_path / "arbitrary-file"
    outside.write_bytes(b"keep")
    assert (
        cleanup_uploads(
            [SimpleNamespace(status="completed", payload={"upload_id": invalid})]
        )
        == 0
    )
    assert outside.read_bytes() == b"keep"
