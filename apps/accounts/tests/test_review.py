import os
import secrets
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.apps import apps
from django.conf import settings
from django.contrib.auth.models import Permission
from django.core.cache import cache
from django.db import connection
from django.db.models.deletion import ProtectedError
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIRequestFactory

from apps.accounts.models import Account, AuditEvent, ConsentRecord, Learner
from apps.accounts.permissions import IsAssignedAdvisor
from apps.accounts.services import accept_consent, audit, provision_account
from apps.core.middleware import tenant_context
from apps.reference.models import (
    RefAdvisorAssignment,
    RefCourseAccess,
    RefMembership,
    RefUser,
)

from .test_accounts import (
    Secret,
    client_for,
    register_fake_erase_hook,
)

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize("state", ["missing", "inactive", "invalid_role"])
def test_unusable_membership_is_indistinguishable_and_rate_limited(identities, password, state):
    account = identities["student"]
    with tenant_context():
        rows = RefMembership.objects.filter(user_id=account.ref_user_id)
        if state == "missing":
            rows.delete()
        elif state == "inactive":
            rows.update(active=False)
    client = client_for()
    unknown = client.post("/api/v1/auth/login", {
        "email": "missing-review@example.test", "password": password,
    }, format="json")
    # L0 rejects invalid role values. Simulate an unusable repository result
    # instead of bypassing that database constraint to exercise fail-closed login.
    with patch("apps.accounts.api.RefMembership.objects.filter", wraps=RefMembership.objects.filter) as membership:
        if state == "invalid_role":
            membership.return_value = SimpleNamespace(first=lambda: SimpleNamespace(role="unusable"))
        for _ in range(settings.LOGIN_MAX_FAILURES):
            response = client.post("/api/v1/auth/login", {
                "email": account.university_email, "password": password,
            }, format="json")
            assert response.status_code == 401
            assert response.json() == unknown.json()
    assert client.post("/api/v1/auth/login", {
        "email": account.university_email, "password": password,
    }, format="json").status_code == 429


@pytest.mark.parametrize("role", [None, "student", "instructor", "advisor", "other"])
@pytest.mark.parametrize("method,path,success", [
    ("get", "/advisor/students/t03-student", 200),
    ("post", "/advisor/students/t03-student/notes", 201),
    ("get", "/courses/T03-A/graph", 200),
])
def test_openapi_advisor_route_matrix(identities, role, method, path, success):
    response = getattr(client_for(identities[role] if role else None), method)(path, {}, format="json")
    assert response.status_code == (401 if role is None else success if role == "advisor" else 404)


@pytest.mark.parametrize("kwargs", [{}, {"studentId": "missing"}, {"courseId": "missing"},
                                     {"student_id": "t03-other", "course_id": "T03-A"}])
def test_advisor_unknown_kwargs_fail_closed(identities, kwargs):
    from django.http import Http404
    request = APIRequestFactory().get("/")
    request.user = identities["advisor"]
    with pytest.raises(Http404):
        IsAssignedAdvisor().has_permission(request, SimpleNamespace(kwargs=kwargs))


@pytest.mark.parametrize("which", ["assignment", "advisor", "student"])
def test_advisor_inactive_scope_returns_404(identities, which):
    with tenant_context():
        if which == "assignment":
            RefAdvisorAssignment.objects.filter(advisor_id=identities["advisor"].ref_user_id).update(active=False)
        else:
            RefMembership.objects.filter(user_id=identities[which].ref_user_id).update(active=False)
    assert client_for(identities["advisor"]).get("/advisor/students/t03-student").status_code == 404


@pytest.mark.parametrize("entry", ["django", "wsgi", "asgi"])
def test_unknown_policy_rejects_application_initialization(entry):
    script = (
        "import importlib,sys\n"
        "try:\n"
        " import django\n"
        " django.setup() if sys.argv[1]=='django' else importlib.import_module('config.'+sys.argv[1])\n"
        "except Exception as exc:\n"
        " print(type(exc).__name__)\n"
        "else:\n"
        " print('started')\n"
    )
    env = os.environ.copy()
    env.update(WITHDRAWAL_POLICY="invalid", DJANGO_SETTINGS_MODULE="config.settings.dev")
    result = subprocess.run([sys.executable, "-c", script, entry], env=env,
                            capture_output=True, text=True, timeout=30)
    assert result.stdout.strip() == "ImproperlyConfigured"


def test_cache_clear_does_not_remove_database_lockout(identities, password):
    client = client_for()
    payload = {"email": identities["student"].university_email, "password": "invalid-test-credential"}
    for _ in range(settings.LOGIN_MAX_FAILURES):
        assert client.post("/api/v1/auth/login", payload, format="json").status_code == 401
    cache.clear()
    payload["password"] = password
    assert client.post("/api/v1/auth/login", payload, format="json").status_code == 429


def test_160_junk_emails_cannot_evict_victim_lockout(identities, password):
    client = client_for()
    victim = {"email": identities["student"].university_email, "password": "invalid-test-credential"}
    for _ in range(settings.LOGIN_MAX_FAILURES):
        client.post("/api/v1/auth/login", victim, format="json")
    statuses = [client.post("/api/v1/auth/login", {
        "email": f"flood{number}@example.test", "password": "invalid-test-credential",
    }, format="json").status_code for number in range(160)]
    assert statuses.count(401) <= 50 - settings.LOGIN_MAX_FAILURES
    response = client.post("/api/v1/auth/login", {**victim, "password": password}, format="json")
    assert response.status_code == 429
    assert int(response["Retry-After"]) > 0
    model = apps.get_model("accounts", "LoginThrottle")
    assert not any("@" in row.key for row in model.objects.all())


@pytest.mark.django_db(transaction=True)
def test_database_throttle_serializes_concurrent_processes():
    env = os.environ.copy()
    env["POSTGRES_DB"] = connection.settings_dict["NAME"]
    env["DJANGO_SETTINGS_MODULE"] = "config.settings.dev"

    def attempt(_):
        result = subprocess.run([
            sys.executable, "-m", "apps.accounts.tests.throttle_worker",
            "concurrent-review@example.test", "127.0.0.31",
        ], env=env, capture_output=True, text=True, timeout=45)
        assert result.returncode == 0
        return int(result.stdout.strip())

    with ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(attempt, range(8)))
    assert statuses.count(401) == settings.LOGIN_MAX_FAILURES
    assert statuses.count(429) == 8 - settings.LOGIN_MAX_FAILURES
    # A fresh process must observe the same committed lockout.
    assert attempt(None) == 429


@pytest.mark.parametrize("operation", ["change", "password", "delete"])
def test_non_superuser_admin_cannot_mutate_superuser(identities, password, operation):
    staff, target = identities["instructor"], identities["student"]
    staff.is_staff = True
    staff.save(update_fields=["is_staff"])
    staff.user_permissions.add(*Permission.objects.filter(content_type__app_label="accounts",
                                                          codename__in=["change_account", "delete_account"]))
    target.is_staff = target.is_superuser = True
    target.save(update_fields=["is_staff", "is_superuser"])
    client = client_for(staff)
    path = f"/admin/accounts/account/{target.pk}/{operation}/"
    replacement = Secret(secrets.token_urlsafe(28))
    response = client.post(path, {"password1": replacement, "password2": replacement,
                                  "university_email": "edited@example.test", "post": "yes"})
    assert response.status_code == 403
    target.refresh_from_db()
    assert target.check_password(password)
    assert not target.check_password(replacement)


@pytest.mark.parametrize("status", [401, 403, 404])
def test_project_exception_handler_on_plain_drf_view(identities, status):
    config = {"EXCEPTION_HANDLER": "apps.accounts.api.exception_handler"}
    with override_settings(REST_FRAMEWORK=config):
        client = client_for(identities["student"] if status != 401 else None, csrf=status == 403)
        response = client.post("/plain/private", {}, format="json") if status == 403 else client.get("/plain/private")
    assert response.status_code == status
    assert response.json()["error"]["code"] == {401: "unauthenticated", 403: "csrf_failed", 404: "not_found"}[status]


def test_provision_existing_instructor_preserves_capabilities(identities, password):
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id="review-existing",
                               name={"ar": "حساب", "en": "Account"})
        RefCourseAccess.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id="review-existing",
                                       course_id="T03-A", access_role="instructor", can_review=True, can_publish=True)
    account = provision_account(email="existing@example.test", role="instructor", ref_user_id="review-existing",
                                password=password, courses=["T03-A"])
    with tenant_context():
        access = RefCourseAccess.objects.get(user_id=account.ref_user_id, course_id="T03-A")
        assert access.can_review and access.can_publish


def test_withdraw_without_consent_is_conflict_and_keeps_identity(identities):
    account = identities["student"]
    learner_id = Learner.objects.get(account=account).pk
    response = client_for(account).post("/api/v1/consent", {
        "course_id": "T03-A", "action": "withdraw", "form_version": settings.CONSENT_VERSION,
    }, format="json")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "conflict"
    assert Learner.objects.get(account=account).pk == learner_id
    assert not ConsentRecord.objects.filter(learner_id=learner_id).exists()


def test_me_after_erase_reports_none_without_audit_lookup(identities):
    account = identities["student"]
    with patch("apps.accounts.services.timezone.now", return_value=timezone.now()):
        accept_consent(account, "T03-A", settings.CONSENT_VERSION)
        register_fake_erase_hook()
        client = client_for(account)
        assert client.delete("/api/v1/me/data", {"confirm": True}, format="json").status_code == 204
    with patch.object(AuditEvent.objects, "filter", side_effect=AssertionError("Consent must not read audit.")):
        response = client.get("/api/v1/me")
    assert response.json()["courses"][0]["consent"] == "none"


@pytest.mark.parametrize("policy", ["delink", "retain", "delete"])
def test_me_consent_state_and_reconsent_identity_follow_link_policy(identities, policy):
    account = identities["student"]
    client = client_for(account)
    fixed_time = timezone.now()
    with patch("apps.accounts.services.timezone.now", return_value=fixed_time):
        accept_consent(account, "T03-A", settings.CONSENT_VERSION)
        original_learner = Learner.objects.get(account=account)
        if policy == "delete":
            register_fake_erase_hook()
        with override_settings(WITHDRAWAL_POLICY=policy):
            with patch.object(AuditEvent.objects, "filter", side_effect=AssertionError("No consent lookup through audit.")):
                response = client.post("/api/v1/consent", {
                    "course_id": "T03-A", "action": "withdraw", "form_version": settings.CONSENT_VERSION,
                }, format="json")
                assert response.status_code == 200
                expected = "withdrawn" if policy == "retain" else "none"
                assert response.json()["courses"][0]["consent"] == expected
                assert client.get("/api/v1/me").json()["courses"][0]["consent"] == expected
        proof = ConsentRecord.objects.get(learner=original_learner)
        assert proof.status == "withdrawn" and proof.withdrawn_at == fixed_time.astimezone(UTC).replace(
            hour=0, minute=0, second=0, microsecond=0,
        )
        original_learner.refresh_from_db()
        assert original_learner.account_id == (account.pk if policy == "retain" else None)
        accept_consent(account, "T03-A", settings.CONSENT_VERSION)
        current_learner = Learner.objects.get(account=account)
        assert (current_learner.pk == original_learner.pk) == (policy == "retain")
        # Equal timestamps must not let random proof UUIDs override active consent.
        ConsentRecord.objects.filter(learner_id__in=[original_learner.pk, current_learner.pk]).update(
            consented_at=fixed_time.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0),
        )
        with patch.object(AuditEvent.objects, "filter", side_effect=AssertionError("No consent lookup through audit.")):
            assert client.get("/api/v1/me").json()["courses"][0]["consent"] == "active"


def test_consent_proof_protects_tombstone_from_cascade(identities):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner = Learner.objects.get(account=account)
    with pytest.raises(ProtectedError):
        learner.delete()


@pytest.mark.parametrize("entity,entity_id", [("learner", "course:T03-A"), ("invented", "course:T03-A"),
                                              ("course", "person@example.test"), ("course", "personal name")])
def test_audit_rejects_personal_or_unrecognized_identifiers(identities, entity, entity_id):
    with pytest.raises(ValueError):
        audit(identities["student"], "course.publish", entity, entity_id)


def test_admin_provision_audit_actor_is_staff(identities, password):
    staff = identities["instructor"]
    staff.is_staff = staff.is_superuser = True
    staff.save(update_fields=["is_staff", "is_superuser"])
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id="review-admin-created",
                               name={"ar": "حساب", "en": "Account"})
    response = client_for(staff).post("/admin/accounts/account/add/", {
        "university_email": "review-created@example.test", "ref_user_id": "review-admin-created",
        "role": "student", "courses": ["T03-A"], "password1": password, "password2": password,
        "_save": "Save",
    })
    assert response.status_code == 302
    created = Account.objects.get(ref_user_id="review-admin-created")
    assert AuditEvent.objects.get(action="account.create", entity_id=str(created.pk)).actor_id == staff.pk


def test_login_password_length_is_bounded(identities):
    response = client_for().post("/api/v1/auth/login", {
        "email": identities["student"].university_email, "password": Secret("x" * 1025),
    }, format="json")
    assert response.status_code == 400
    assert response.json()["error"]["details"]["password"] == ["max_length"]


@pytest.mark.parametrize("key", ["answer", "elapsed_ms", "email", "name", "ElapsedMs"])
def test_d9_unknown_keys_are_forbidden(identities, key):
    response = client_for(identities["student"]).put("/api/v1/me/preferences", {key: "x"}, format="json")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "forbidden_field"


def test_real_config_urls_cover_csrf_login_and_me(identities, password):
    with override_settings(ROOT_URLCONF="config.urls"):
        account = identities["student"]
        with tenant_context():
            RefMembership.objects.filter(user_id=account.ref_user_id).update(active=False)
        client = client_for(csrf=True)
        assert client.get("/api/v1/auth/csrf").status_code == 204
        response = client.post("/api/v1/auth/login", {
            "email": account.university_email, "password": password,
        }, format="json", HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
        assert response.status_code == 401
        assert client.get("/api/v1/me").status_code == 401
        with tenant_context():
            RefMembership.objects.filter(user_id=account.ref_user_id).update(active=True)
        response = client.post("/api/v1/auth/login", {
            "email": account.university_email, "password": password,
        }, format="json", HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
        assert response.status_code == 200
        assert client.get("/api/v1/me").status_code == 200
