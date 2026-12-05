"""Committed PostgreSQL tuple-metadata probes for the B2-R unlinking regression."""

import uuid

import pytest
from django.conf import settings
from django.contrib.sessions.models import Session
from django.db import connection, models, transaction
from django.db.models import Exists, OuterRef, Q
from django.db.models.expressions import Col
from django.db.models.functions import Cast
from django.test import override_settings

from apps.accounts.models import (
    Account,
    AuditEvent,
    ConsentRecord,
    Learner,
    LoginFailureGuard,
    LoginReservation,
    LoginThrottle,
    Preference,
)
from apps.accounts.permissions import require_active_consent
from apps.accounts.services import accept_consent, erase_learner, provision_account
from apps.core.middleware import tenant_context
from apps.reference.models import RefUser
from apps.reference.records import RecordRepository

from .test_accounts import Secret, client_for, register_fake_erase_hook

pytestmark = pytest.mark.django_db(transaction=True)


@pytest.fixture
def committed_identity(password):
    # Reference tables are unmanaged and survive TransactionTestCase flushes.
    # Unique records avoid collisions without mutating shared fixture data.
    token = uuid.uuid4().hex
    course_id = f"R8-{token}"
    with tenant_context():
        RecordRepository().create_course(course_id, {
            "code": course_id, "title": {"ar": "R8", "en": "R8"}, "majorId": "R8-major",
        })
        accounts = []
        for label in ("owner", "noise"):
            ref_id = f"r8-{label}-{token}"
            RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id, name={})
            accounts.append(provision_account(email=f"{ref_id}@example.test", role="student",
                                              ref_user_id=ref_id, password=password, courses=[course_id]))
    return accounts[0], course_id


def tuple_metadata(query):
    # Col/Cast keep the probes in Django's query compiler: no SQL strings,
    # unmanaged test models, connection cursors or extra database privileges.
    annotations = {}
    alias = query.query.get_initial_alias()
    for name in ("xmin", "xmax", "ctid", "tableoid"):
        field = models.TextField()
        field.set_attributes_from_name(name)
        field.model = query.model
        annotations[f"row_{name}"] = Cast(Col(alias, field), models.TextField())
    return query.annotate(**annotations)


def account_tuple(account):
    return tuple_metadata(Account.objects.filter(pk=account.pk)).values_list(
        "row_xmin", "row_xmax", "row_ctid", "row_tableoid",
    ).get()


def system_join_leaks(learner_id):
    sources = [
        Account.objects.all(),
        AuditEvent.objects.filter(Q(actor__isnull=False) | Q(entity="account")),
        Session.objects.all(),
        Preference.objects.all(),
        LoginThrottle.objects.all(),
        LoginReservation.objects.all(),
        LoginFailureGuard.objects.all(),
    ]
    targets = [Learner.objects.filter(pk=learner_id), ConsentRecord.objects.filter(learner_id=learner_id)]
    leaks = {}
    for source in sources:
        left = tuple_metadata(source)
        assert left.exists(), source.model._meta.db_table  # Every source has committed noise.
        for target in targets:
            right = tuple_metadata(target)
            assert right.exists()
            label = f"{source.model._meta.db_table}->{target.model._meta.db_table}"
            for left_column in ("row_xmin", "row_xmax"):
                for right_column in ("row_xmin", "row_xmax"):
                    matches = left.exclude(**{left_column: "0"}).annotate(
                        linked=Exists(right.exclude(**{right_column: "0"}).filter(
                            **{right_column: OuterRef(left_column)},
                        )),
                    ).filter(linked=True).count()
                    if matches:
                        leaks[f"{label}:{left_column}={right_column}"] = matches
            # ctid is relation-local and commonly collides across unrelated
            # tables. A physical tuple identifier includes tableoid as well.
            physical_matches = left.annotate(linked=Exists(right.filter(
                row_ctid=OuterRef("row_ctid"), row_tableoid=OuterRef("row_tableoid"),
            ))).filter(linked=True).count()
            if physical_matches:
                leaks[f"{label}:tableoid+ctid"] = physical_matches
    return leaks


@pytest.mark.parametrize("operation,policy", [
    ("withdraw", "delink"), ("withdraw", "delete"),
    ("erase", "delink"), ("erase", "delete"), ("direct_erase", "delink"),
])
def test_detachment_leaves_no_account_keyed_tuple_join(committed_identity, password, operation, policy):
    assert not connection.in_atomic_block
    assert not settings.SESSION_SAVE_EVERY_REQUEST
    account, course_id = committed_identity
    client = client_for()
    assert client.post("/api/v1/auth/login", {
        "email": "r8-noise@example.test", "password": Secret("invalid-test-credential"),
    }, format="json").status_code == 401
    assert client.post("/api/v1/auth/login", {
        "email": account.university_email, "password": password,
    }, format="json").status_code == 200
    assert client.put("/api/v1/me/preferences", {"ui_language": "en"}, format="json").status_code == 200
    assert client.post("/api/v1/consent", {
        "course_id": course_id, "action": "accept", "form_version": settings.CONSENT_VERSION,
    }, format="json").status_code == 200
    learner = Learner.objects.get(account=account, course_id=course_id)
    before = account_tuple(account)
    sessions = list(Session.objects.order_by("pk").values_list("pk", "session_data"))
    register_fake_erase_hook()
    with override_settings(WITHDRAWAL_POLICY=policy):
        if operation == "withdraw":
            response = client.post("/api/v1/consent", {
                "course_id": course_id, "action": "withdraw", "form_version": settings.CONSENT_VERSION,
            }, format="json")
            assert response.status_code == 200
        elif operation == "erase":
            assert client.delete("/api/v1/me/data", {"confirm": True}, format="json").status_code == 204
        else:
            erase_learner(learner)
    assert not connection.in_atomic_block  # All writes have really committed.
    learner.refresh_from_db()
    assert learner.account_id is None
    assert ConsentRecord.objects.get(learner=learner).status == "withdrawn"
    assert client.get("/api/v1/me").status_code == 200
    assert list(Session.objects.order_by("pk").values_list("pk", "session_data")) == sessions
    leaks = system_join_leaks(learner.pk)
    assert not leaks, leaks
    assert account_tuple(account) == before


@pytest.mark.parametrize("operation", ["accept", "event_permission"])
def test_existing_learner_serialization_never_stamps_the_account(committed_identity, operation):
    account, course_id = committed_identity
    accept_consent(account, course_id, settings.CONSENT_VERSION)
    before = account_tuple(account)
    with transaction.atomic():
        if operation == "accept":
            accept_consent(account, course_id, settings.CONSENT_VERSION)
        else:
            require_active_consent(account, course_id)
            Learner.objects.filter(account=account, course_id=course_id).update(status="active")
    assert account_tuple(account) == before
