"""Exercise hostile JSON in a disposable process, including pre-fix decoder crashes."""

import os
import sys


def main():
    try:
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")
        import django
        django.setup()
        from rest_framework.test import APIRequestFactory, force_authenticate

        from apps.accounts.api import (
            ConsentView,
            LoginView,
            MyDataView,
            PreferencesView,
        )
        from apps.accounts.models import Account

        depth, endpoint = int(sys.argv[1]), sys.argv[2]
        body = '{"a":' * depth + '1' + '}' * depth
        method, view = {
            "login": ("post", LoginView), "preferences": ("put", PreferencesView),
            "consent": ("post", ConsentView), "data": ("delete", MyDataView),
        }[endpoint]
        request = getattr(APIRequestFactory(), method)("/", body, content_type="application/json")
        if endpoint != "login":
            force_authenticate(request, user=Account())
        response = view.as_view()(request)
        print(response.status_code, response.data["error"]["code"])
        return 0
    except Exception as exc:
        print(type(exc).__name__)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
