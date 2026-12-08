import logging
from contextlib import contextmanager

from django.conf import settings
from django.db import connection, transaction

logger = logging.getLogger(__name__)


@contextmanager
def tenant_context():
    with transaction.atomic():
        with connection.cursor() as cursor:
            cursor.execute("SELECT current_setting('app.tenant_id', true)")
            previous = cursor.fetchone()[0] or ""
            cursor.execute("SELECT set_config('app.tenant_id', %s, true)", [settings.NOTCH_TENANT_ID])
        failed = False
        try:
            yield
        except BaseException:
            failed = True
            raise
        finally:
            if not connection.needs_rollback:
                try:
                    with connection.cursor() as cursor:
                        cursor.execute("SELECT set_config('app.tenant_id', %s, true)", [previous])
                except Exception:
                    logger.exception("Failed to restore tenant context")
                    if not failed:
                        raise


class TenantMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        with tenant_context():
            return self.get_response(request)


class WakeWorkersMiddleware:
    """Touch the shared wake file after unsafe requests so idle background workers resume
    (apps.core.wake). Does nothing unless NOTCH_WAKE_FILE is set."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        from apps.core import wake

        response = self.get_response(request)
        if request.method not in wake.SAFE_METHODS:
            wake.signal()
        return response
