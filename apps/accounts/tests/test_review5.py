import bz2
import codecs
import io
import json
import zlib
from unittest.mock import Mock, patch

import pytest
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework.exceptions import ParseError

from apps.accounts.parsers import BoundedJSONParser

from .test_accounts import client_for, register_fake_erase_hook

BAD_ENCODINGS = ["zlib", "base64", "bz2", "hex", "rot_13", "quopri", "uu", "not-a-real-encoding"]
ENDPOINTS = [
    ("post", "/api/v1/auth/login", {"email": "codec-review@example.test", "password": "invalid-test-credential"}),
    ("put", "/api/v1/me/preferences", {"ui_language": "ar"}),
    ("post", "/api/v1/consent", {"course_id": "T03-A", "action": "accept", "form_version": "2026-11"}),
    ("delete", "/api/v1/me/data", {"confirm": True}),
]


@pytest.mark.django_db
@pytest.mark.parametrize("encoding", BAD_ENCODINGS)
@pytest.mark.parametrize("method,url,payload", ENDPOINTS, ids=[row[1] for row in ENDPOINTS])
@pytest.mark.parametrize("valid_csrf", [True, False])
def test_non_text_and_unknown_charset_are_safe_with_or_without_csrf(identities, encoding, method, url, payload, valid_csrf):
    client = client_for(None if url.endswith("login") else identities["student"], csrf=True)
    client.get("/api/v1/auth/csrf")
    if method == "delete":
        register_fake_erase_hook()
    headers = {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value} if valid_csrf else {}
    response = getattr(client, method)(url, json.dumps(payload).encode("utf-8"),
                                       content_type=f"application/json; charset={encoding}", **headers)
    assert response.status_code in ({400} if valid_csrf else {400, 403})
    assert response.json()["error"]["code"] == ("validation_error" if response.status_code == 400 else "csrf_failed")


@pytest.mark.django_db
@pytest.mark.parametrize("valid_csrf", [True, False])
def test_rejection_is_safe_when_django_csrf_reads_drf_request_post(valid_csrf):
    client = client_for(csrf=True)
    client.get("/api/v1/auth/csrf")
    headers = {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value} if valid_csrf else {}
    original_check = CsrfViewMiddleware._check_token
    original_parse = BoundedJSONParser.parse
    with patch.object(CsrfViewMiddleware, "_check_token", autospec=True, side_effect=original_check) as check:
        with patch.object(BoundedJSONParser, "parse", autospec=True, side_effect=original_parse) as parser:
            with patch("apps.accounts.api.validated", side_effect=AssertionError("View must not process this body.")) as view:
                response = client.post("/api/v1/auth/login", b"not-valid-zlib",
                                       content_type="application/json; charset=zlib", **headers)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "validation_error"
    check.assert_called_once()
    parser.assert_called_once()
    view.assert_not_called()


@pytest.mark.parametrize("encoding,compress", [("zlib", zlib.compress), ("bz2", bz2.compress)])
def test_compressed_bomb_is_rejected_without_instantiating_a_decoder(encoding, compress):
    compressed = compress(b" " * (1024 * 1024) + b"{}")
    assert len(compressed) < 4096
    stream = io.BytesIO(compressed)
    with patch("apps.accounts.parsers.codecs.getincrementaldecoder", side_effect=AssertionError("No transform decoder.")) as factory:
        with pytest.raises(ParseError):
            BoundedJSONParser().parse(stream, media_type=f"application/json; charset={encoding}",
                                      parser_context={"encoding": encoding})
        factory.assert_not_called()
        assert stream.tell() == 0


@pytest.mark.parametrize("failure", [RuntimeError("decoder failed"), OSError("decoder failed"), TypeError("decoder failed")])
def test_any_utf_decoder_exception_is_a_parse_error(failure):
    decoder = Mock()
    decoder.decode.side_effect = failure
    with patch("apps.accounts.parsers.codecs.getincrementaldecoder", return_value=lambda: decoder):
        with pytest.raises(ParseError):
            BoundedJSONParser().parse(io.BytesIO(b"{}"))


def test_decoder_factory_exception_is_a_parse_error():
    with patch("apps.accounts.parsers.codecs.getincrementaldecoder", side_effect=RuntimeError("factory failed")):
        with pytest.raises(ParseError):
            BoundedJSONParser().parse(io.BytesIO(b"{}"))


def test_non_string_decoder_output_is_rejected():
    decoder = Mock()
    decoder.decode.return_value = b"{}"
    with patch("apps.accounts.parsers.codecs.getincrementaldecoder", return_value=lambda: decoder):
        with pytest.raises(ParseError):
            BoundedJSONParser().parse(io.BytesIO(b"{}"))


def test_final_json_reader_exception_is_a_parse_error():
    with patch("rest_framework.parsers.codecs.getreader", side_effect=OSError("reader failed")):
        with pytest.raises(ParseError):
            BoundedJSONParser().parse(io.BytesIO(b"{}"))


@pytest.mark.parametrize("encoding", [
    "utf-8", "utf-8-sig", "utf-16", "utf-16-le", "utf-16-be", "utf-32", "utf-32-le", "utf-32-be",
    "UTF8", "UTF_8_SIG", "UTF_16_LE", "UTF_32_BE",
])
def test_allowlisted_text_encodings_and_normalized_aliases_remain_supported(encoding):
    raw = '{"safe": "text"}'.encode(encoding)
    result = BoundedJSONParser().parse(io.BytesIO(raw), media_type=f"application/json; charset={encoding}",
                                      parser_context={"encoding": encoding})
    assert result == {"safe": "text"}
    assert codecs.lookup(encoding).name.startswith("utf-")


@pytest.mark.parametrize("encoding", ["ascii", "latin-1", "cp1252"])
def test_unlisted_text_encodings_are_rejected(encoding):
    with pytest.raises(ParseError):
        BoundedJSONParser().parse(io.BytesIO(b"{}"), parser_context={"encoding": encoding})
