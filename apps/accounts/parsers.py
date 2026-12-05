import codecs
from io import BytesIO

from django.conf import settings
from django.utils.http import parse_header_parameters
from rest_framework.exceptions import ParseError
from rest_framework.parsers import JSONParser

MAX_JSON_DEPTH = 32
ALLOWED_JSON_ENCODINGS = frozenset({
    "utf-8", "utf-8-sig", "utf-16", "utf-16-le", "utf-16-be",
    "utf-32", "utf-32-le", "utf-32-be",
})


def json_encoding(media_type, context):
    """Validate the declared charset even when Django ignored an unknown codec."""
    encoding = context.get("encoding") or settings.DEFAULT_CHARSET
    request = context.get("request")
    header = media_type or ""
    if request is not None:
        header = request.META.get("CONTENT_TYPE") or header
    if header:
        _, params = parse_header_parameters(header)
        encoding = params.get("charset", encoding)
    try:
        canonical_name = codecs.lookup(encoding).name
    except Exception:
        raise ParseError("Unsupported JSON encoding.") from None
    if canonical_name not in ALLOWED_JSON_ENCODINGS:
        raise ParseError("Unsupported JSON encoding.")
    return canonical_name


class BoundedJSONParser(JSONParser):
    """Only UTF text codecs may decode; bound depth before constructing JSON data."""

    def parse(self, stream, media_type=None, parser_context=None):
        context = dict(parser_context or {})
        # CSRF may read DRF request.POST before checking its header. Reject codecs
        # before instantiating a decoder or reading bytes on that path too.
        encoding = json_encoding(media_type, context)
        context["encoding"] = encoding
        try:
            decoder = codecs.getincrementaldecoder(encoding)()
        except Exception:
            raise ParseError("Unsupported JSON encoding.") from None
        chunks = []
        depth = 0
        in_string = False
        escaped = False
        while True:
            chunk = stream.read(8192)
            try:
                text = decoder.decode(chunk, final=not chunk)
            except Exception:
                raise ParseError("Invalid JSON encoding.") from None
            if not isinstance(text, str):
                raise ParseError("JSON decoding must produce text.")
            for value in text:
                if in_string:
                    if escaped:
                        escaped = False
                    elif value == "\\":
                        escaped = True
                    elif value == '"':
                        in_string = False
                elif value == '"':
                    in_string = True
                elif value in ("{", "["):
                    depth += 1
                    if depth > MAX_JSON_DEPTH:
                        raise ParseError("JSON nesting exceeds the maximum depth of 32.")
                elif value in ("}", "]"):
                    depth -= 1
                    if depth < 0:
                        raise ParseError("Unbalanced JSON containers.")
            if not chunk:
                break
            chunks.append(chunk)
        try:
            return super().parse(BytesIO(b"".join(chunks)), media_type, context)
        except ParseError:
            raise
        except Exception:
            raise ParseError("Invalid JSON encoding or content.") from None
