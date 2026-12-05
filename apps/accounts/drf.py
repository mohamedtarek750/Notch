"""Import-safe project DRF defaults; usable while APIView is being initialized."""

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import Http404
from rest_framework import exceptions
from rest_framework.authentication import SessionAuthentication

from .errors import EraseServiceUnavailable, ForbiddenField


class AccountSessionAuthentication(SessionAuthentication):
    def authenticate_header(self, request):
        return "Session"

    def enforce_csrf(self, request):
        try:
            super().enforce_csrf(request)
        except exceptions.PermissionDenied:
            raise exceptions.PermissionDenied("CSRF verification failed.", code="csrf_failed") from None


def exception_handler(exc, context):
    """Project error envelope; import DRF's handler only after its views are loaded."""
    from rest_framework.views import exception_handler as drf_exception_handler

    from .hooks import EraseHookUnavailable

    if isinstance(exc, EraseHookUnavailable):
        exc = EraseServiceUnavailable()

    if isinstance(exc, DjangoValidationError):
        codes = {key: [error.code or "invalid" for error in values]
                 for key, values in exc.error_dict.items()} if hasattr(exc, "error_dict") else {}
        exc = exceptions.ValidationError(codes)
    response = drf_exception_handler(exc, context)
    if response is None:
        return None
    details = {}
    if isinstance(exc, ForbiddenField):
        code, message, details = "forbidden_field", "Forbidden request field.", exc.get_codes()
    elif isinstance(exc, exceptions.ValidationError):
        code, message, details = "validation_error", "Invalid request.", exc.get_codes()
    elif isinstance(exc, (exceptions.NotAuthenticated, exceptions.AuthenticationFailed)):
        code, message = "unauthenticated", "A valid session is required."
    elif isinstance(exc, (Http404, exceptions.NotFound)):
        code, message = "not_found", "Resource not found."
    elif isinstance(exc, exceptions.Throttled):
        code, message = "rate_limited", "Login failure limit reached."
    elif isinstance(exc, exceptions.ParseError):
        code, message = "validation_error", "Invalid JSON request."
    else:
        code = getattr(exc, "get_codes", lambda: "error")()
        message = str(getattr(exc, "detail", "Request failed."))
    response.data = {"error": {"code": code, "message": message, "details": details}}
    return response
