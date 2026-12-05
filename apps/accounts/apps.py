from django.apps import AppConfig
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured


class AccountsConfig(AppConfig):
    name = "apps.accounts"
    default_auto_field = "django.db.models.BigAutoField"

    def ready(self):
        if settings.WITHDRAWAL_POLICY not in {"delink", "retain", "delete"}:
            raise ImproperlyConfigured("Unknown WITHDRAWAL_POLICY; expected delink, retain or delete.")
        from .throttling import validate_login_settings
        validate_login_settings()
        from . import checks  # noqa: F401
