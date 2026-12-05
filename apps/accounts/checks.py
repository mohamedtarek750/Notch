from django.conf import settings
from django.core.checks import Error, Warning, register
from django.core.exceptions import ImproperlyConfigured

from .hooks import EraseHookUnavailable, get_erase_learner_hook
from .services import withdrawal_policy
from .throttling import validate_login_settings


@register()
def check_withdrawal_policy(app_configs, **kwargs):
    try:
        withdrawal_policy()
    except ImproperlyConfigured as exc:
        code = "accounts.E002" if settings.WITHDRAWAL_POLICY == "delete" else "accounts.E001"
        return [Error(str(exc), id=code)]
    try:
        get_erase_learner_hook()
    except EraseHookUnavailable:
        return [Warning("DELETE /me/data returns 503 until the T-06 erase hook is registered.", id="accounts.W001")]
    return []


@register()
def check_login_settings(app_configs, **kwargs):
    try:
        validate_login_settings()
    except ImproperlyConfigured as exc:
        return [Error(str(exc), id="accounts.E003")]
    return []
