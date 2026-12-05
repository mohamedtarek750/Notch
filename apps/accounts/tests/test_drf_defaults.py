import os
import subprocess
import sys
import textwrap

import pytest


@pytest.mark.parametrize("mode", ["view", "check", "isolated_import"])
def test_cold_drf_defaults_are_import_safe_and_return_conventions(mode):
    script = textwrap.dedent('''
        import sys
        try:
            from django.conf import settings
            settings.REST_FRAMEWORK = {
                **settings.REST_FRAMEWORK,
                "DEFAULT_AUTHENTICATION_CLASSES": ["apps.accounts.drf.AccountSessionAuthentication"],
                "EXCEPTION_HANDLER": "apps.accounts.drf.exception_handler",
            }
            if sys.argv[1] == "isolated_import":
                import apps.accounts.drf
                assert "rest_framework.views" not in sys.modules
                print("imported without views")
            else:
                import django
                django.setup()
                if sys.argv[1] == "check":
                    from django.core.management import call_command
                    call_command("check")
                    print("system check passed")
                else:
                    from rest_framework.permissions import IsAuthenticated
                    from rest_framework.response import Response
                    from rest_framework.test import APIRequestFactory
                    from rest_framework.views import APIView

                    class ProtectedView(APIView):
                        permission_classes = [IsAuthenticated]

                        def get(self, request):
                            return Response({})

                    response = ProtectedView.as_view()(APIRequestFactory().get("/private"))
                    assert response.status_code == 401
                    assert response.data == {"error": {
                        "code": "unauthenticated", "message": "A valid session is required.", "details": {},
                    }}
                    assert response["WWW-Authenticate"] == "Session"
                    print("401 unauthenticated with conventions envelope")
        except Exception as exc:
            print(type(exc).__name__)
            raise SystemExit(1)
    ''')
    env = os.environ.copy()
    env["DJANGO_SETTINGS_MODULE"] = "config.settings.dev"
    result = subprocess.run([sys.executable, "-c", script, mode], env=env,
                            capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stdout
    assert {"view": "401 unauthenticated with conventions envelope",
            "check": "system check passed",
            "isolated_import": "imported without views"}[mode] in result.stdout
    if mode == "check":
        assert "accounts.W001" not in result.stderr
        assert "System check identified no issues" in result.stdout


def test_missing_erase_hook_emits_warning(monkeypatch):
    from django.core.checks import run_checks

    from apps.accounts import hooks

    monkeypatch.setattr(hooks, "_erase_learner_hook", None)
    assert any(issue.id == "accounts.W001" for issue in run_checks())
