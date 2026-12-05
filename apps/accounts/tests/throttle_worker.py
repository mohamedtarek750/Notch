"""Subprocess helper for the pytest cross-worker throttle regression test."""

import os
import sys


def main():
    try:
        os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")
        import django
        django.setup()
        from django.conf import settings
        from rest_framework.test import APIClient
        settings.ALLOWED_HOSTS = ["testserver"]
        settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
        response = APIClient().post("/api/v1/auth/login", {
            "email": sys.argv[1], "password": "invalid-test-credential",
        }, format="json", REMOTE_ADDR=sys.argv[2])
        print(response.status_code)
        return 0
    except Exception as exc:
        # Never print connection information, credentials, response bodies or frames.
        print(type(exc).__name__)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
