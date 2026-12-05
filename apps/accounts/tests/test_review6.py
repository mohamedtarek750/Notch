import io
import secrets
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from django.apps import apps
from django.conf import settings
from django.contrib.auth.models import Permission
from django.core.checks import Error, Warning, run_checks
from django.core.exceptions import ImproperlyConfigured, ValidationError
from django.core.management import call_command
from django.core.management.base import CommandError
from django.http import Http404
from django.test import override_settings
from rest_framework.test import APIRequestFactory

from apps.accounts.models import (
    Account,
    AuditEvent,
    ConsentRecord,
    Learner,
    LoginReservation,
    LoginThrottle,
)
from apps.accounts.permissions import IsCourseInstructor, IsCourseStudent
from apps.accounts.services import accept_consent, provision_account
from apps.core.middleware import tenant_context
from apps.reference.models import RefCourseAccess, RefMembership, RefUser

from .test_accounts import Secret, client_for

pytestmark = pytest.mark.django_db


def admin_client():
    client = client_for(csrf=True)
    client.get("/admin/login/")
    return client


def admin_payload(client, email, password):
    return {"username": email, "password": password, "csrfmiddlewaretoken": client.cookies["csrftoken"].value}


def test_admin_login_shares_pair_and_ip_throttle_and_correct_credentials_work(identities, password):
    staff = identities["instructor"]
    staff.is_staff = True
    staff.save(update_fields=["is_staff"])
    good = admin_client()
    assert good.post("/admin/login/", admin_payload(good, staff.university_email, password)).status_code == 302
    attack = admin_client()
    statuses = [attack.post("/admin/login/", admin_payload(
        attack, staff.university_email, Secret("invalid-test-credential"),
    )).status_code for _ in range(60)]
    assert statuses[:settings.LOGIN_MAX_FAILURES] == [200] * settings.LOGIN_MAX_FAILURES
    assert statuses[settings.LOGIN_MAX_FAILURES:] == [429] * (60 - settings.LOGIN_MAX_FAILURES)
    assert LoginThrottle.objects.filter(failures=settings.LOGIN_MAX_FAILURES).exists()
    assert LoginReservation.objects.count() == settings.LOGIN_MAX_FAILURES
    api = client_for().post("/api/v1/auth/login", {
        "email": staff.university_email, "password": password,
    }, format="json")
    assert api.status_code == 429 and int(api["Retry-After"]) > 0
    other = admin_client()
    assert other.post("/admin/login/", admin_payload(other, staff.university_email, password),
                      REMOTE_ADDR="127.0.0.2").status_code == 302


def test_admin_password_spray_hits_shared_ip_cap():
    client = admin_client()
    statuses = [client.post("/admin/login/", admin_payload(
        client, f"admin-spray-{index}@example.test", Secret("invalid-test-credential"),
    )).status_code for index in range(60)]
    assert statuses[:50] == [200] * 50
    assert statuses[50:] == [429] * 10
    assert LoginReservation.objects.count() == 50


def test_successful_nonstaff_credentials_are_an_admin_failure(identities, password):
    client = admin_client()
    response = client.post("/admin/login/", admin_payload(client, identities["student"].university_email, password))
    assert response.status_code == 200
    assert LoginThrottle.objects.get().failures == 1
    assert LoginReservation.objects.count() == 1


@pytest.mark.parametrize("policy", ["delink", "retain"])
def test_revoked_course_access_does_not_hide_or_prevent_withdrawal(identities, policy):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    with tenant_context():
        RefCourseAccess.objects.filter(user_id=account.ref_user_id, course_id="T03-A").update(active=False)
    client = client_for(account)
    courses = client.get("/api/v1/me").json()["courses"]
    assert len(courses) == 1 and courses[0]["consent"] == "active"
    assert not courses[0]["can_review"] and not courses[0]["can_publish"]
    with override_settings(WITHDRAWAL_POLICY=policy):
        response = client.post("/api/v1/consent", {
            "course_id": "T03-A", "action": "withdraw", "form_version": settings.CONSENT_VERSION,
        }, format="json")
    assert response.status_code == 200
    assert ConsentRecord.objects.get(course_id="T03-A").status == "withdrawn"
    if policy == "retain":
        assert response.json()["courses"][0]["consent"] == "withdrawn"
    # Revoked access never grants a new consent.
    assert client.post("/api/v1/consent", {
        "course_id": "T03-A", "action": "accept", "form_version": settings.CONSENT_VERSION,
    }, format="json").status_code == 404


def test_ipv6_pair_limit_uses_the_64_prefix(identities):
    payload = {"email": identities["student"].university_email, "password": Secret("invalid-test-credential")}
    client = client_for()
    statuses = [client.post("/api/v1/auth/login", payload, format="json",
                            REMOTE_ADDR=f"2001:db8:1:2::{number:x}").status_code for number in range(30)]
    assert statuses == [401] * settings.LOGIN_MAX_FAILURES + [429] * (30 - settings.LOGIN_MAX_FAILURES)
    assert LoginThrottle.objects.count() == 1
    assert LoginReservation.objects.values("ip_key").distinct().count() == 1


def test_ipv6_ip_cap_uses_the_64_prefix_across_emails():
    client = client_for()
    statuses = [client.post("/api/v1/auth/login", {
        "email": f"ipv6-spray-{number}@example.test", "password": Secret("invalid-test-credential"),
    }, format="json", REMOTE_ADDR=f"2001:db8:1:2::{number % 30:x}").status_code for number in range(60)]
    assert statuses == [401] * 50 + [429] * 10
    assert LoginReservation.objects.values("ip_key").distinct().count() == 1


@pytest.mark.parametrize("policy", ["delink", "retain", "delete"])
def test_missing_erase_hook_returns_503_without_mutations(identities, policy):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    learner_id = Learner.objects.get(account=account).pk
    audit_count = AuditEvent.objects.count()
    with override_settings(WITHDRAWAL_POLICY=policy):
        response = client_for(account).delete("/api/v1/me/data", {"confirm": True}, format="json")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"
    assert Learner.objects.get(pk=learner_id).account_id == account.pk
    assert ConsentRecord.objects.get(learner_id=learner_id).status == "active"
    assert AuditEvent.objects.count() == audit_count


@pytest.mark.parametrize("policy", ["delink", "retain"])
def test_missing_erase_hook_warns_without_failing_checks(policy):
    with override_settings(WITHDRAWAL_POLICY=policy):
        issues = run_checks()
    assert any(isinstance(issue, Warning) and issue.id == "accounts.W001" for issue in issues)
    assert not any(isinstance(issue, Error) for issue in issues)


@pytest.mark.parametrize("conflict", ["membership", "course"])
def test_provisioning_refuses_existing_conflicting_reference_role(identities, password, conflict):
    ref_id = f"r6-conflict-{conflict}"
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id, name={"ar": "حساب", "en": "Account"})
        if conflict == "membership":
            RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id, role="instructor")
        else:
            RefCourseAccess.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id,
                                           course_id="T03-A", access_role="instructor", can_review=True)
    with pytest.raises(ValidationError, match="conflict"):
        provision_account(email=f"{conflict}-conflict@example.test", role="student", ref_user_id=ref_id,
                          password=password, courses=["T03-A"])
    assert not Account.objects.filter(ref_user_id=ref_id).exists()
    with tenant_context():
        if conflict == "membership":
            assert RefMembership.objects.get(user_id=ref_id).role == "instructor"
        else:
            assert RefCourseAccess.objects.get(user_id=ref_id).access_role == "instructor"


def test_command_reports_conflicting_role_clearly(identities, password):
    ref_id = "r6-command-conflict"
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id, name={"ar": "حساب", "en": "Account"})
        RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id, role="advisor")
    with patch("apps.accounts.management.commands.create_account.getpass", return_value=password):
        with pytest.raises(CommandError, match="conflict"):
            call_command("create_account", email="command-conflict@example.test", role="student",
                         ref_user_id=ref_id, stdout=io.StringIO())


def test_admin_shows_conflicting_role_as_form_error(identities, password):
    from apps.accounts.forms import AccountCreationForm
    ref_id = "r6-admin-conflict"
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id, name={"ar": "حساب", "en": "Account"})
        RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id, role="advisor")
    form = AccountCreationForm(data={"university_email": "form-conflict@example.test", "ref_user_id": ref_id,
                                     "role": "student", "courses": [], "password1": password, "password2": password})
    assert not form.is_valid()
    assert "conflict" in str(form.errors)


@pytest.mark.parametrize("operation", ["change", "password", "delete"])
def test_non_superuser_cannot_mutate_another_staff_account(identities, password, operation):
    actor, target = identities["instructor"], identities["advisor"]
    for account in (actor, target):
        account.is_staff = True
        account.save(update_fields=["is_staff"])
    actor.user_permissions.add(*Permission.objects.filter(content_type__app_label="accounts",
                                                          codename__in=["change_account", "delete_account"]))
    replacement = Secret(secrets.token_urlsafe(28))
    response = client_for(actor).post(f"/admin/accounts/account/{target.pk}/{operation}/", {
        "password1": replacement, "password2": replacement, "post": "yes",
        "university_email": "must-not-change@example.test",
    })
    assert response.status_code == 403
    target.refresh_from_db()
    assert target.check_password(password)


@pytest.mark.parametrize("value", [0, -1, "invalid", False])
def test_invalid_ip_failure_limit_is_a_system_check_error(value):
    with override_settings(LOGIN_IP_MAX_FAILURES=value):
        assert any(issue.id == "accounts.E003" for issue in run_checks())


def test_zero_ip_failure_limit_prevents_application_startup():
    with override_settings(LOGIN_IP_MAX_FAILURES=0):
        with pytest.raises(ImproperlyConfigured, match="LOGIN_IP_MAX_FAILURES"):
            apps.get_app_config("accounts").ready()


@pytest.mark.parametrize("permission,role", [(IsCourseStudent, "student"), (IsCourseInstructor, "instructor")])
@pytest.mark.parametrize("kwargs", [{}, {"courseId": "T03-B"}, {"unrelated": "T03-A"}])
def test_course_permissions_fail_closed_without_keyerror(identities, permission, role, kwargs):
    request = APIRequestFactory().get("/")
    request.user = identities[role]
    with pytest.raises(Http404):
        permission().has_permission(request, SimpleNamespace(kwargs=kwargs))


@pytest.mark.parametrize("permission,role", [(IsCourseStudent, "student"), (IsCourseInstructor, "instructor")])
def test_course_permissions_accept_openapi_course_id_alias(identities, permission, role):
    request = APIRequestFactory().get("/")
    request.user = identities[role]
    assert permission().has_permission(request, SimpleNamespace(kwargs={"courseId": "T03-A"}))
