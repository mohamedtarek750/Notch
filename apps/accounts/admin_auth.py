import math
from functools import wraps

from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.debug import sensitive_variables
from rest_framework.exceptions import Throttled

from .throttling import client_ip, login_attempt


class ThrottledAdminAuthenticationForm(AdminAuthenticationForm):
    @sensitive_variables()
    def clean(self):
        email = self.cleaned_data.get("username")
        password = self.cleaned_data.get("password")
        if email is None or not password:
            return super().clean()
        email = email.strip().casefold()
        self.cleaned_data["username"] = email
        ip = client_ip(self.request)
        failure = None
        with login_attempt(email, ip) as attempt:
            try:
                result = super().clean()
            except ValidationError as exc:
                # Leave the reservation context normally, so invalid form
                # responses commit failures rather than rolling them back.
                failure = exc
            else:
                attempt.succeeded = True
        if failure is not None:
            raise failure
        return result


def install_admin_login_throttle(site):
    if getattr(site.login, "_accounts_throttled", False):
        return
    original_login = site.login

    @never_cache
    @wraps(original_login)
    def login(request, extra_context=None):
        try:
            return original_login(request, extra_context)
        except Throttled as exc:
            response = JsonResponse({"error": {
                "code": "rate_limited", "message": "Login failure limit reached.", "details": {},
            }}, status=429)
            response["Retry-After"] = str(max(1, math.ceil(exc.wait or 1)))
            return response

    login._accounts_throttled = True
    site.login_form = ThrottledAdminAuthenticationForm
    site.login = login
