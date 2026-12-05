import uuid

import pytest

from apps.staff.upload_storage import FileTooLarge, store_upload


def test_actual_stream_size_is_bounded_even_if_reported_size_is_wrong(
    settings, tmp_path
):
    settings.MATERIAL_UPLOAD_DIR = tmp_path
    settings.MAX_UPLOAD_BYTES = 4

    class Upload:
        size = 1

        def chunks(self):
            yield b"abcd"
            yield b"efgh"

    with pytest.raises(FileTooLarge):
        store_upload(Upload(), uuid.uuid4())
    assert not list(tmp_path.iterdir())
