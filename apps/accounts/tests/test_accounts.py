import io
import secrets
import sys
import time
from unittest.mock import Mock, patch

import pytest
from django.apps import apps
from django.conf import settings
from django.contrib import admin
from django.core.cache import cache
from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import DatabaseError, IntegrityError, transaction
from django.test import Client, override_settings
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.test import APIClient

from apps.accounts.models import Account, AuditEvent, ConsentRecord, Learner, Preference
from apps.accounts.services import (
    accept_consent,
    audit,
    get_or_create_learner,
    provision_account,
    withdraw_consent,
    withdrawal_policy,
)
from apps.core.middleware import tenant_context
from apps.reference.models import (
    RefAdvisorAssignment,
    RefCourseAccess,
    RefMembership,
    RefUser,
)
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db


class Secret(str):
    def __repr__(self):
        return "<redacted>"


@pytest.fixture(autouse=True)
def api_settings(settings, monkeypatch):
    settings.ROOT_URLCONF = "apps.accounts.tests.urls"
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    cache.clear()
    hooks = sys.modules.get("apps.accounts.hooks")
    if hooks:
        monkeypatch.setattr(hooks, "_erase_learner_hook", None)


def register_fake_erase_hook(callback=None):
    from apps.accounts.hooks import register_erase_learner_hook
    callback = callback or Mock()
    register_erase_learner_hook(callback)
    return callback


@pytest.fixture
def password():
    return Secret(secrets.token_urlsafe(28))


@pytest.fixture
def identities(password):
    with tenant_context():
        repo = RecordRepository()
        for course_id in ("T03-A", "T03-B"):
            repo.create_course(course_id, {
                "code": course_id, "title": {"ar": "مقرر", "en": "Course"},
                "majorId": "T03-major",
            })
        result = {}
        for role in ("student", "instructor", "advisor"):
            ref_id = f"t03-{role}"
            RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id,
                                   name={"ar": "حساب", "en": "Account"})
            result[role] = provision_account(
                email=f"{role}@example.test", role=role, ref_user_id=ref_id,
                password=password, courses=["T03-A"],
            )
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id="t03-other", name={})
        result["other"] = provision_account(
            email="other@example.test", role="student", ref_user_id="t03-other",
            password=password, courses=["T03-B"],
        )
        RefAdvisorAssignment.objects.create(
            tenant_id=settings.NOTCH_TENANT_ID, advisor_id=result["advisor"].ref_user_id,
            student_id=result["student"].ref_user_id,
        )
        return result


def client_for(account=None, csrf=False):
    client = APIClient(enforce_csrf_checks=csrf)
    if account:
        client.force_login(account)
    return client


ENDPOINTS = [
    ("get", "/api/v1/health/", None, 200, 200),
    ("get", "/api/v1/auth/csrf", None, 204, 204),
    ("post", "/api/v1/auth/login", {}, 400, 400),
    ("post", "/api/v1/auth/logout", {}, 401, 204),
    ("get", "/api/v1/me", None, 401, 200),
    ("put", "/api/v1/me/preferences", {"ui_language": "ar"}, 401, 200),
    ("get", "/api/v1/me/data", None, 401, 200),
    ("delete", "/api/v1/me/data", {"confirm": True}, 401, 204),
    # Student onboarding: instructors and advisors get 403 (see STUDENT_ONLY below).
    ("get", "/api/v1/me/onboarding", None, 401, 200),
    ("put", "/api/v1/me/onboarding", {"draft": {"learning_language": "english"}}, 401, 200),
    # Every answer is optional (D-LS2): an empty questionnaire completes with automatic defaults.
    ("post", "/api/v1/me/onboarding/complete", {}, 401, 200),
    # Phase 7 personalization: students only, like onboarding.
    ("get", "/api/v1/me/personalization", None, 401, 200),
    ("put", "/api/v1/me/personalization", {"automatic": True}, 401, 200),
    ("post", "/api/v1/me/personalization/choices", {"signal": "style", "value": "analogy"}, 401, 200),
    ("post", "/api/v1/me/personalization/reset", {}, 401, 200),
    ("post", "/api/v1/consent", {
        "course_id": "T03-A", "action": "accept", "form_version": "2026-11",
    }, 401, 200),
]

STUDENT_ONLY = {"/api/v1/me/onboarding", "/api/v1/me/onboarding/complete", "/api/v1/me/personalization",
                "/api/v1/me/personalization/choices", "/api/v1/me/personalization/reset"}


@pytest.mark.parametrize("role", [None, "student", "instructor", "advisor"])
@pytest.mark.parametrize("method,url,data,anonymous,authenticated", ENDPOINTS,
                         ids=[f"{row[0]} {row[1]}" for row in ENDPOINTS])
def test_role_endpoint_matrix(identities, role, method, url, data, anonymous, authenticated):
    client = client_for(identities[role] if role else None)
    expected = authenticated if role else anonymous
    if role in {"instructor", "advisor"} and url == "/api/v1/consent":
        expected = 404
    if role in {"instructor", "advisor"} and url in STUDENT_ONLY:
        expected = 403
    if role and method == "delete":
        register_fake_erase_hook()
    response = getattr(client, method)(url, data, format="json")
    assert response.status_code == expected
    if expected == 401:
        assert response.json()["error"]["code"] == "unauthenticated"


def test_matrix_covers_all_endpoint_methods():
    found = set()

    def walk(patterns, prefix=""):
        for pattern in patterns:
            route = prefix + str(pattern.pattern)
            if isinstance(pattern, URLResolver):
                walk(pattern.url_patterns, route)
            elif isinstance(pattern, URLPattern) and route.startswith("api/v1/"):
                cls = getattr(pattern.callback, "view_class", None)
                methods = [m for m in ("get", "post", "put", "delete", "patch")
                           if cls and hasattr(cls, m)] if cls else ["get"]
                found.update((method, "/" + route) for method in methods)

    walk(get_resolver().url_patterns)
    assert found == {(row[0], row[1]) for row in ENDPOINTS}


def test_provisioning_links_reference_and_hashes_password(identities, password):
    account = identities["student"]
    assert account.check_password(password)
    assert account.password != password
    assert "role" not in {f.name for f in Account._meta.fields}
    with tenant_context():
        assert RefMembership.objects.get(user_id=account.ref_user_id).role == "student"
        assert RefCourseAccess.objects.get(user_id=account.ref_user_id).access_role == "student"
    assert Learner.objects.filter(account=account, course_id="T03-A").count() == 1
    assert Account in admin.site._registry


def test_password_validation_and_atomic_provisioning(identities):
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id="t03-invalid", name={})
    with pytest.raises(ValidationError):
        provision_account(email="invalid@example.test", role="student",
                          ref_user_id="t03-invalid", password="123", courses=[])
    assert not Account.objects.filter(ref_user_id="t03-invalid").exists()
    with pytest.raises(ValidationError):
        provision_account(email="invalid@example.test", role="student",
                          ref_user_id="missing", password=None, courses=[])


def test_command_prompts_without_password_arguments(identities, password):
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id="t03-command", name={})
    output = io.StringIO()
    with patch("apps.accounts.management.commands.create_account.getpass", return_value=password):
        call_command("create_account", email="command@example.test", role="student",
                     ref_user_id="t03-command", course=["T03-A"], stdout=output)
    assert Account.objects.get(ref_user_id="t03-command").check_password(password)
    assert password not in output.getvalue()
    with pytest.raises(CommandError):
        call_command("create_account", email="bad@example.test", role="unknown", ref_user_id="x")


def test_me_derives_roles_and_no_private_learner_id(identities):
    account = identities["instructor"]
    with tenant_context():
        RefCourseAccess.objects.filter(user_id=account.ref_user_id).update(can_publish=True)
    response = client_for(account).get("/api/v1/me")
    data = response.json()
    assert data["role"] == "instructor"
    assert data["courses"] == [{"course_id": "T03-A", "access_role": "instructor",
                                "can_review": False, "can_publish": True, "consent": "none"}]
    assert "learner_id" not in response.content.decode()
    assert "password" not in response.content.decode()


@pytest.mark.parametrize("field,value", [("ui_language", "fr"), ("presentation", "long"),
                                          ("lesson_language", "fr"), ("unknown", "x")])
def test_preferences_reject_invalid_fields(identities, field, value):
    response = client_for(identities["student"]).put(
        "/api/v1/me/preferences", {field: value}, format="json")
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "validation_error"
    assert field in response.json()["error"]["details"]


def test_preferences_and_data_export_are_own_only(identities):
    account = identities["student"]
    client = client_for(account)
    preferences = {"lesson_language": "mixed", "presentation": "steps", "ui_language": "en"}
    assert client.put("/api/v1/me/preferences", preferences, format="json").json() == preferences
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    data = client.get("/api/v1/me/data").json()
    assert data["account"]["university_email"] == account.university_email
    assert data["preferences"] == preferences
    assert {row["course_id"] for row in data["learners"]} == {"T03-A"}
    assert {row["course_id"] for row in data["consents"]} == {"T03-A"}
    assert "password" not in str(data)
    assert identities["other"].university_email not in str(data)


def test_onboarding_drafts_completion_and_export_are_scoped(identities):
    account = identities["student"]
    client = client_for(account)
    first = {"learning_language": "arabic_technical", "practice_language": "choose_during_practice"}
    response = client.put("/api/v1/me/onboarding", {"draft": first}, format="json")
    assert response.status_code == 200
    assert response.json() == {"draft": first, "completed": False}
    assert client.get("/api/v1/me/onboarding").json() == {"draft": first, "completed": False}
    second = {"presentations": ["step_by_step", "visual_explanations"], "explanation_detail": "balanced"}
    assert client.put("/api/v1/me/onboarding", {"draft": second}, format="json").json()["draft"] == {**first, **second}
    all_answers = {
        **first, **second,
        "learning_goals": ["deep_understanding", "exam_preparation"],
        "session_duration": "30_60", "study_organization": "after_lectures",
    }
    assert client.put("/api/v1/me/onboarding", {"draft": all_answers}, format="json").status_code == 200
    completed = client.post("/api/v1/me/onboarding/complete", {}, format="json")
    assert completed.status_code == 200 and completed.json() == {"draft": all_answers, "completed": True}
    first_timestamp = Preference.objects.get(account=account).onboarding_completed_at
    assert client.post("/api/v1/me/onboarding/complete", {}, format="json").status_code == 200
    preference = Preference.objects.get(account=account)
    assert preference.onboarding_completed_at == first_timestamp
    assert preference.lesson_language == "ar" and preference.presentation == "steps"
    assert client.get("/api/v1/me").json()["onboarding_completed"] is True
    export = client.get("/api/v1/me/data").json()
    assert export["onboarding"] == {"draft": all_answers, "completed_at": first_timestamp.isoformat().replace("+00:00", "Z")}
    other = client_for(identities["other"])
    assert other.get("/api/v1/me/onboarding").json() == {"draft": {}, "completed": False}


def test_settings_edit_a_completed_questionnaire_without_reopening_onboarding(identities):
    account = identities["student"]
    client = client_for(account)
    answers = {
        "learning_language": "english", "practice_language": "english", "presentations": ["visual_explanations"],
        "explanation_detail": "balanced", "learning_goals": ["foundations"], "session_duration": "15_30",
        "study_organization": "regularly",
    }
    client.put("/api/v1/me/onboarding", {"draft": answers}, format="json")
    assert client.post("/api/v1/me/onboarding/complete", {}, format="json").status_code == 200
    completed_at = Preference.objects.get(account=account).onboarding_completed_at
    change = {"learning_language": "arabic_technical", "presentations": ["worked_examples"], "explanation_detail": "detailed"}
    response = client.put("/api/v1/me/onboarding", {"draft": change}, format="json")
    assert response.status_code == 200 and response.json() == {"draft": {**answers, **change}, "completed": True}
    preference = Preference.objects.get(account=account)
    assert (preference.lesson_language, preference.presentation) == ("ar", "example")
    assert preference.onboarding_completed_at == completed_at
    # A completed questionnaire cannot be emptied from settings.
    assert client.put("/api/v1/me/onboarding", {"draft": {"learning_goals": []}}, format="json").status_code == 400
    assert Preference.objects.get(account=account).onboarding_draft["learning_goals"] == ["foundations"]


def test_legacy_preferences_prefill_only_unambiguous_questionnaire_answers(identities):
    account = identities["student"]
    Preference.objects.create(account=account, lesson_language="ar", presentation="steps")
    assert client_for(account).get("/api/v1/me/onboarding").json() == {
        "draft": {"learning_language": "arabic_technical", "presentations": ["step_by_step"]},
        "completed": False,
    }


@pytest.mark.parametrize("draft", [
    {"unknown": "value"},
    {"learning_language": "unsupported"},
    {"presentations": ["automatic", "worked_examples"]},
    {"activities": ["automatic", "interactive_labs"]},
    {"guidance": "always"},
    {"interface_language": "egyptian_arabic"},
    {"practice_language": ["english"]},
    {"skipped": ["unknown"]},
    {"skipped": ["guidance", "guidance"]},
    {"skipped": "guidance"},
    {"skipped": ["guidance"], "guidance": "balanced"},
])
def test_onboarding_rejects_invalid_answers(identities, draft):
    response = client_for(identities["student"]).put("/api/v1/me/onboarding", {"draft": draft}, format="json")
    assert response.status_code == 400


def test_every_onboarding_answer_is_optional(identities):
    """D-LS2: skipping is allowed everywhere; a missing answer means NOTCH decides automatically."""
    account = identities["student"]
    client = client_for(account)
    response = client.post("/api/v1/me/onboarding/complete", {}, format="json")
    assert response.status_code == 200 and response.json() == {"draft": {}, "completed": True}
    preference = Preference.objects.get(account=account)
    assert (preference.lesson_language, preference.presentation, preference.ui_language) == (None, None, None)
    assert client.get("/api/v1/me").json()["onboarding_completed"] is True


def test_skipped_questions_are_remembered_until_answered(identities):
    client = client_for(identities["student"])
    draft = client.put("/api/v1/me/onboarding", {"draft": {"skipped": ["guidance", "activities"]}}, format="json").json()["draft"]
    assert draft == {"skipped": ["guidance", "activities"]}
    draft = client.put("/api/v1/me/onboarding", {"draft": {"guidance": "independent"}}, format="json").json()["draft"]
    assert draft == {"skipped": ["activities"], "guidance": "independent"}
    draft = client.put("/api/v1/me/onboarding", {"draft": {"skipped": ["guidance"]}}, format="json").json()["draft"]
    assert draft == {"skipped": ["activities", "guidance"]}
    # An emptied multi-select at completion counts as skipped rather than blocking the student.
    client.put("/api/v1/me/onboarding", {"draft": {"learning_goals": []}}, format="json")
    completed = client.post("/api/v1/me/onboarding/complete", {}, format="json").json()
    assert completed == {"draft": {"skipped": ["activities", "guidance", "learning_goals"]}, "completed": True}


def test_new_questions_project_interface_and_egyptian_arabic(identities):
    account = identities["student"]
    client = client_for(account)
    answers = {"interface_language": "arabic", "learning_language": "egyptian_arabic",
               "activities": ["interactive_labs", "practice_questions"], "guidance": "recommended"}
    assert client.put("/api/v1/me/onboarding", {"draft": answers}, format="json").status_code == 200
    assert client.post("/api/v1/me/onboarding/complete", {}, format="json").json() == {"draft": answers, "completed": True}
    preference = Preference.objects.get(account=account)
    # Egyptian Arabic lessons start from Arabic; scored questions keep their approved language (D-LS3).
    assert (preference.ui_language, preference.lesson_language) == ("ar", "ar")
    assert client.get("/api/v1/me").json()["preferences"]["ui_language"] == "ar"


def test_settings_reset_an_answer_to_automatic(identities):
    account = identities["student"]
    client = client_for(account)
    answers = {"learning_language": "arabic_technical", "interface_language": "english", "presentations": ["step_by_step"]}
    client.put("/api/v1/me/onboarding", {"draft": answers}, format="json")
    assert client.post("/api/v1/me/onboarding/complete", {}, format="json").status_code == 200
    reset = {"skipped": ["learning_language", "presentations"]}
    response = client.put("/api/v1/me/onboarding", {"draft": reset}, format="json")
    assert response.status_code == 200
    assert response.json() == {"draft": {"interface_language": "english", **reset}, "completed": True}
    preference = Preference.objects.get(account=account)
    assert (preference.lesson_language, preference.presentation, preference.ui_language) == (None, None, "en")
    # A legacy value never refills an answer the student reset.
    Preference.objects.filter(account=account).update(lesson_language="ar")
    assert "learning_language" not in client.get("/api/v1/me/onboarding").json()["draft"]


@pytest.mark.parametrize("role", ["instructor", "advisor"])
def test_non_students_cannot_use_onboarding(identities, role):
    client = client_for(identities[role])
    assert client.get("/api/v1/me/onboarding").status_code == 403
    assert client.put("/api/v1/me/onboarding", {"draft": {"learning_language": "english"}}, format="json").status_code == 403
    assert client.post("/api/v1/me/onboarding/complete", {}, format="json").status_code == 403


def test_session_login_csrf_and_logout(identities, password, caplog):
    client = client_for(csrf=True)
    payload = {"email": identities["student"].university_email, "password": password}
    assert client.post("/api/v1/auth/login", payload, format="json").status_code == 403
    assert client.get("/api/v1/auth/csrf").status_code == 204
    token = client.cookies["csrftoken"].value
    response = client.post("/api/v1/auth/login", payload, format="json", HTTP_X_CSRFTOKEN=token)
    assert response.status_code == 200
    assert "sessionid" in client.cookies
    assert client.get("/api/v1/me").status_code == 200
    assert client.post("/api/v1/auth/logout", {}, format="json").json()["error"]["code"] == "csrf_failed"
    token = client.cookies["csrftoken"].value
    assert client.post("/api/v1/auth/logout", {}, format="json", HTTP_X_CSRFTOKEN=token).status_code == 204
    assert client.get("/api/v1/me").status_code == 401
    assert password not in caplog.text


def test_login_csrf_accepts_only_environment_trusted_frontend_origin(identities, password, settings):
    settings.CSRF_TRUSTED_ORIGINS = ["http://127.0.0.1:3008"]
    client = client_for(csrf=True)
    assert client.get("/api/v1/auth/csrf").status_code == 204
    token = client.cookies["csrftoken"].value
    payload = {"email": identities["student"].university_email, "password": password}
    rejected = client.post(
        "/api/v1/auth/login", payload, format="json", HTTP_X_CSRFTOKEN=token,
        HTTP_ORIGIN="http://localhost:3008",
    )
    assert rejected.status_code == 403
    assert rejected.json()["error"]["code"] == "csrf_failed"
    accepted = client.post(
        "/api/v1/auth/login", payload, format="json", HTTP_X_CSRFTOKEN=token,
        HTTP_ORIGIN="http://127.0.0.1:3008",
    )
    assert accepted.status_code == 200


@pytest.mark.parametrize("url,method,payload", [
    ("/api/v1/me/preferences", "put", {"ui_language": "ar"}),
    ("/api/v1/me/data", "delete", {"confirm": True}),
    ("/api/v1/consent", "post", {"course_id": "T03-A", "action": "accept", "form_version": "2026-11"}),
])
def test_authenticated_unsafe_endpoints_enforce_csrf(identities, url, method, payload):
    response = getattr(client_for(identities["student"], csrf=True), method)(url, payload, format="json")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "csrf_failed"


def test_auth_endpoints_accept_json_only(identities):
    response = client_for(identities["student"]).put(
        "/api/v1/me/preferences", {"ui_language": "ar"}, format="multipart")
    assert response.status_code == 415


def test_login_enumeration_and_throttle_pair_expiry(identities, password, caplog):
    client = client_for()
    known = {"email": identities["student"].university_email, "password": "incorrect"}
    unknown = {"email": "missing@example.test", "password": "incorrect"}
    first = client.post("/api/v1/auth/login", known, format="json")
    other = client.post("/api/v1/auth/login", unknown, format="json")
    assert first.status_code == other.status_code == 401
    assert first.json() == other.json()
    for _ in range(settings.LOGIN_MAX_FAILURES - 1):
        assert client.post("/api/v1/auth/login", known, format="json").status_code == 401
    limited = client.post("/api/v1/auth/login", {**known, "password": password}, format="json")
    assert limited.status_code == 429
    assert limited.json()["error"]["code"] == "rate_limited"
    assert 0 < int(limited["Retry-After"]) <= settings.LOGIN_FAILURE_WINDOW_SECONDS
    assert client.post("/api/v1/auth/login", known, format="json", REMOTE_ADDR="127.0.0.2").status_code == 401
    expired = time.time() + settings.LOGIN_FAILURE_WINDOW_SECONDS + 1
    with patch("apps.accounts.throttling.time.time", return_value=expired):
        assert client.post("/api/v1/auth/login", {**known, "password": password}, format="json").status_code == 200
    assert password not in caplog.text


def test_inactive_account_has_same_login_error(identities, password):
    account = identities["student"]
    account.is_active = False
    account.save(update_fields=["is_active"])
    response = client_for().post("/api/v1/auth/login", {
        "email": account.university_email, "password": password,
    }, format="json")
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_credentials"


@pytest.mark.parametrize("candidate", ["123", "password", "incorrect"])
def test_login_validation_does_not_reveal_identity(identities, candidate):
    client = client_for()
    known = client.post("/api/v1/auth/login", {
        "email": identities["student"].university_email, "password": candidate,
    }, format="json")
    unknown = client.post("/api/v1/auth/login", {
        "email": "missing@example.test", "password": candidate,
    }, format="json")
    assert known.status_code == unknown.status_code == 401
    assert known.json() == unknown.json()


def test_accept_is_scoped_versioned_idempotent(identities):
    account = identities["student"]
    client = client_for(account)
    payload = {"course_id": "T03-B", "action": "accept", "form_version": settings.CONSENT_VERSION}
    assert client.post("/api/v1/consent", payload, format="json").status_code == 404
    assert not Learner.objects.filter(account=account, course_id="T03-B").exists()
    payload["course_id"] = "T03-A"
    payload["form_version"] = "wrong"
    assert client.post("/api/v1/consent", payload, format="json").status_code == 400
    payload["form_version"] = settings.CONSENT_VERSION
    for _ in range(2):
        assert client.post("/api/v1/consent", payload, format="json").status_code == 200
    assert ConsentRecord.objects.filter(learner__account=account, status="active").count() == 1


def test_accept_creates_learner_only_for_existing_course_access(identities):
    account = identities["student"]
    Learner.objects.filter(account=account).delete()
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    assert Learner.objects.filter(account=account, course_id="T03-A").count() == 1


def test_withdraw_delinks_mapping_and_blocks_events(identities):
    account = identities["student"]
    client = client_for(account)
    assert client.post("/stub/T03-A/event", {}, format="json").status_code == 409
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    assert client.post("/stub/T03-A/event", {}, format="json").status_code == 200
    learner = Learner.objects.get(account=account)
    withdraw_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner.refresh_from_db()
    assert learner.account_id is None
    consent = ConsentRecord.objects.get(learner=learner)
    assert consent.status == "withdrawn" and consent.withdrawn_at is not None
    response = client.post("/stub/T03-A/event", {}, format="json")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "consent_required"


def test_delink_does_not_leave_mapping_in_audit(identities):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner_id = Learner.objects.get(account=account).pk
    withdraw_consent(account, "T03-A", settings.CONSENT_VERSION)
    assert not AuditEvent.objects.filter(actor=account, entity_id=str(learner_id)).exists()


def test_delink_response_reports_none_without_learner_mapping(identities):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    client = client_for(account)
    response = client.post("/api/v1/consent", {
        "course_id": "T03-A", "action": "withdraw", "form_version": settings.CONSENT_VERSION,
    }, format="json")
    assert response.status_code == 200
    assert response.json()["courses"][0]["consent"] == "none"
    assert not Learner.objects.filter(account=account).exists()
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    assert client.get("/api/v1/me").json()["courses"][0]["consent"] == "active"


def test_admin_provisions_reference_roles_and_course_access(identities, password):
    account = identities["instructor"]
    account.is_staff = account.is_superuser = True
    account.save(update_fields=["is_staff", "is_superuser"])
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id="t03-admin-created",
                               name={"ar": "حساب", "en": "Account"})
    client = client_for(account)
    response = client.post("/admin/accounts/account/add/", {
        "university_email": "admin-created@example.test", "ref_user_id": "t03-admin-created",
        "role": "student", "courses": ["T03-A"], "password1": password, "password2": password,
        "_save": "Save",
    })
    assert response.status_code == 302
    created = Account.objects.get(ref_user_id="t03-admin-created")
    assert created.check_password(password)
    assert Learner.objects.filter(account=created, course_id="T03-A").exists()
    with tenant_context():
        assert RefMembership.objects.get(user_id=created.ref_user_id).role == "student"


@pytest.mark.parametrize("role", [None, "student", "instructor", "advisor"])
def test_admin_provisioning_is_staff_only(identities, role):
    response = client_for(identities[role] if role else None).get("/admin/accounts/account/add/")
    assert response.status_code == 302
    assert "/admin/login/" in response["Location"]


def test_unknown_policy_fails_dispatch_and_startup_check():
    from django.core.checks import run_checks
    with override_settings(WITHDRAWAL_POLICY="invalid"):
        with pytest.raises(ImproperlyConfigured, match="Unknown WITHDRAWAL_POLICY"):
            withdrawal_policy()
        assert any(error.id == "accounts.E001" for error in run_checks())


@pytest.mark.parametrize("operation", ["withdraw", "erase"])
def test_missing_delete_hook_leaves_data_unchanged(identities, operation):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner = Learner.objects.get(account=account)
    with override_settings(WITHDRAWAL_POLICY="delete"):
        with pytest.raises(ImproperlyConfigured, match="erase_learner hook"):
            if operation == "withdraw":
                withdraw_consent(account, "T03-A", settings.CONSENT_VERSION)
            else:
                from apps.accounts.services import erase_my_data
                erase_my_data(account)
    learner.refresh_from_db()
    assert learner.account_id == account.pk
    assert ConsentRecord.objects.get(learner=learner).status == "active"


def test_erase_calls_hook_is_audited_and_scoped(identities):
    account = identities["student"]
    other = identities["other"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    accept_consent(other, "T03-B", settings.CONSENT_VERSION)
    Preference.objects.create(account=account, ui_language="ar")
    learner = Learner.objects.get(account=account)
    client = client_for(account)
    assert client.delete("/api/v1/me/data", {"confirm": False}, format="json").status_code == 400
    hook = register_fake_erase_hook()
    assert client.delete("/api/v1/me/data", {"confirm": True}, format="json").status_code == 204
    hook.assert_called_once_with(learner.pk)
    learner.refresh_from_db()
    assert learner.account_id is None
    assert learner.status == "erased"
    assert Preference.objects.get(account=account).ui_language == "ar"
    proof = ConsentRecord.objects.get(learner=learner)
    assert proof.status == "withdrawn" and proof.withdrawn_at is not None
    assert Learner.objects.filter(account=other).exists()
    assert ConsentRecord.objects.filter(learner__account=other).exists()
    receipt = AuditEvent.objects.get(action="data.erase")
    assert receipt.actor_id is None
    assert (receipt.entity, receipt.entity_id) == ("consent", "all")
    assert receipt.policy == settings.WITHDRAWAL_POLICY
    assert (receipt.occurred_at.hour, receipt.occurred_at.minute,
            receipt.occurred_at.second, receipt.occurred_at.microsecond) == (0, 0, 0, 0)


@pytest.mark.parametrize("policy", ["delink", "retain", "delete"])
def test_d14a_policy_effects_and_consent_proof(identities, policy):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner = Learner.objects.get(account=account)
    preference = Preference.objects.create(account=account, ui_language="ar", presentation="steps")
    proof = ConsentRecord.objects.get(learner=learner)
    proof_id = proof.pk
    original_status = learner.status
    hook = register_fake_erase_hook()
    with override_settings(WITHDRAWAL_POLICY=policy):
        response = client_for(account).post("/api/v1/consent", {
            "course_id": "T03-A", "action": "withdraw", "form_version": settings.CONSENT_VERSION,
        }, format="json")
    assert response.status_code == 200
    learner.refresh_from_db()
    proof.refresh_from_db()
    preference.refresh_from_db()
    assert proof.pk == proof_id and proof.status == "withdrawn" and proof.withdrawn_at is not None
    assert preference.ui_language == "ar" and preference.presentation == "steps"
    assert learner.account_id == (account.pk if policy == "retain" else None)
    assert learner.status == ("erased" if policy == "delete" else original_status)
    if policy == "delete":
        hook.assert_called_once_with(learner.pk)
    else:
        hook.assert_not_called()
    assert client_for(account).post("/stub/T03-A/event", {}, format="json").status_code == 409
    assert not AuditEvent.objects.filter(actor=account, entity_id=str(learner.pk)).exists()


def test_delete_hook_missing_is_a_configuration_error(identities):
    from django.core.checks import run_checks
    with override_settings(WITHDRAWAL_POLICY="delete"):
        with pytest.raises(ImproperlyConfigured, match="erase_learner hook"):
            withdrawal_policy()
        assert any(error.id == "accounts.E002" for error in run_checks())


def test_delete_hook_registration_passes_configuration_check():
    from django.core.checks import run_checks
    register_fake_erase_hook()
    with override_settings(WITHDRAWAL_POLICY="delete"):
        assert not [error for error in run_checks() if error.id.startswith("accounts.")]


def test_erase_requires_hook_even_with_default_delink_policy(identities):
    from apps.accounts.services import erase_my_data
    with pytest.raises(ImproperlyConfigured, match="erase_learner hook"):
        erase_my_data(identities["student"])


def test_hook_failure_rolls_back_withdrawal_and_audit(identities):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner = Learner.objects.get(account=account)
    audit_count = AuditEvent.objects.count()
    hook = register_fake_erase_hook(Mock(side_effect=RuntimeError("Erase failed.")))
    with override_settings(WITHDRAWAL_POLICY="delete"):
        with pytest.raises(RuntimeError, match="Erase failed"):
            withdraw_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner.refresh_from_db()
    assert learner.account_id == account.pk
    assert ConsentRecord.objects.get(learner=learner).status == "active"
    assert AuditEvent.objects.count() == audit_count
    hook.assert_called_once_with(learner.pk)


def test_hook_observes_withdrawn_consent_before_deleting_learning_data(identities):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner = Learner.objects.get(account=account)

    def erase(learner_id):
        assert learner_id == learner.pk
        assert ConsentRecord.objects.get(learner_id=learner_id).status == "withdrawn"

    register_fake_erase_hook(erase)
    with override_settings(WITHDRAWAL_POLICY="delete"):
        withdraw_consent(account, "T03-A", settings.CONSENT_VERSION)


def test_retain_allows_new_consent_without_changing_learner_identity(identities):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner_id = Learner.objects.get(account=account).pk
    with override_settings(WITHDRAWAL_POLICY="retain"):
        withdraw_consent(account, "T03-A", settings.CONSENT_VERSION)
        accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    assert Learner.objects.get(account=account).pk == learner_id
    assert ConsentRecord.objects.filter(learner_id=learner_id, status="withdrawn").count() == 1
    assert ConsentRecord.objects.filter(learner_id=learner_id, status="active").count() == 1
    assert client_for(account).post("/stub/T03-A/event", {}, format="json").status_code == 200


@pytest.mark.parametrize("role", [None, "student", "instructor", "advisor", "other"])
@pytest.mark.parametrize("kind", ["student", "instructor", "review", "publish"])
def test_course_permission_matrix_and_anonymous(identities, role, kind):
    allowed = {"student": "student", "instructor": "instructor"}
    expected = 401 if role is None else (200 if allowed.get(kind) == role else 404)
    response = client_for(identities[role] if role else None).get(f"/stub/T03-A/{kind}")
    assert response.status_code == expected
    if expected == 404:
        assert response.json()["error"]["code"] == "not_found"


@pytest.mark.parametrize("flag", ["can_review", "can_publish"])
def test_instructor_flags_are_independent(identities, flag):
    account = identities["instructor"]
    with tenant_context():
        RefCourseAccess.objects.filter(user_id=account.ref_user_id).update(**{flag: True})
    client = client_for(account)
    for capability in ("review", "publish"):
        expected = 200 if flag == f"can_{capability}" else 404
        assert client.get(f"/stub/T03-A/{capability}").status_code == expected
    assert client.get("/stub/T03-B/instructor").status_code == 404


def test_other_advisee_and_other_course_hidden(identities):
    client = client_for(identities["advisor"])
    assert client.get("/advisor/students/t03-other").status_code == 404
    assert client.get("/courses/T03-B/graph").status_code == 404


def test_advisor_cannot_access_inactive_advisee(identities):
    with tenant_context():
        RefMembership.objects.filter(user_id=identities["student"].ref_user_id).update(active=False)
    assert client_for(identities["advisor"]).get("/advisor/students/t03-student").status_code == 404


def test_learner_service_checks_access_and_reuses_identity(identities):
    account = identities["student"]
    assert get_or_create_learner(account, "T03-A").pk == get_or_create_learner(account, "T03-A").pk
    from django.http import Http404
    with pytest.raises(Http404):
        get_or_create_learner(account, "T03-B")


def test_audit_is_append_only_without_payload(identities):
    event = audit(identities["instructor"], "consent.accept", "course", str(secrets.token_hex(16)))
    with pytest.raises((DatabaseError, TypeError)), transaction.atomic():
        AuditEvent.objects.filter(pk=event.pk).update(action="changed")
    with pytest.raises((DatabaseError, TypeError)), transaction.atomic():
        event.delete()
    assert "payload" not in {field.name for field in AuditEvent._meta.fields}


def test_audit_database_guard_blocks_base_manager_bypass(identities):
    event = audit(identities["student"], "consent.accept", "course", secrets.token_hex(16))
    with pytest.raises(DatabaseError), transaction.atomic():
        AuditEvent._base_manager.filter(pk=event.pk).update(action="changed")


def test_audit_accepts_opaque_reference_entity_ids(identities):
    event = audit(identities["instructor"], "course.publish", "course", "course:T03-A")
    assert event.entity_id == "course:T03-A"


def test_event_stub_rejects_anonymous_and_other_course(identities):
    assert client_for().post("/stub/T03-A/event", {}, format="json").status_code == 401
    assert client_for(identities["other"]).post("/stub/T03-A/event", {}, format="json").status_code == 404


def test_django_production_password_hashing(password):
    from django.contrib.auth.hashers import check_password, make_password
    with override_settings(PASSWORD_HASHERS=["django.contrib.auth.hashers.PBKDF2PasswordHasher"]):
        encoded = make_password(password)
        assert encoded.startswith("pbkdf2_sha256$")
        assert check_password(password, encoded)


@pytest.mark.parametrize("role", ["student", "instructor", "advisor"])
def test_course_role_is_independent_of_primary_membership(identities, role):
    account = identities[role]
    with tenant_context():
        RefCourseAccess.objects.filter(user_id=account.ref_user_id).update(access_role="instructor")
    assert client_for(account).get("/stub/T03-A/instructor").status_code == 200


def test_active_consent_unique_constraint(identities):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    original = ConsentRecord.objects.get(learner__account=account)
    with pytest.raises(IntegrityError), transaction.atomic():
        ConsentRecord.objects.create(learner=original.learner, course_id="T03-A",
                                     form_version=settings.CONSENT_VERSION, status="active")


def test_l2_schema_privacy_invariants():
    banned = {"answer", "answer_text", "explanation", "explanation_text", "elapsed_ms",
              "elapsedms", "elapsed_time", "duration", "duration_ms", "email", "university_email",
              "name", "display_name", "display_name_ar", "display_name_en", "first_name", "last_name"}
    for model in apps.get_models():
        if model._meta.db_table.startswith("nb_") and model is not Account:
            assert not banned.intersection(field.column.lower() for field in model._meta.local_concrete_fields)


def test_no_registration_or_password_reset_routes():
    client = Client()
    for suffix in ("register", "invite", "reset", "password-reset"):
        assert client.post(f"/api/v1/auth/{suffix}").status_code == 404


def test_me_exposes_the_consent_version_the_consent_endpoint_accepts(identities):
    client = client_for(identities["student"])
    version = client.get("/api/v1/me").json()["consent_version"]
    assert version == settings.CONSENT_VERSION
    response = client.post("/api/v1/consent", {"course_id": "T03-A", "action": "accept", "form_version": version}, format="json")
    assert response.status_code == 200
    assert {row["course_id"]: row["consent"] for row in response.json()["courses"]}["T03-A"] == "active"
