"""Committed-transaction probes for enroll (T-04b, D26/D28): tuple-metadata links and the race.

Reference tables are unmanaged and survive TransactionTestCase flushes, so every record here
uses a unique id. The requests run with the real config/urls.py and really commit.
"""

import secrets
import sys
import threading
import uuid

import pytest
from django.conf import settings
from django.db import connection, connections
from django.db.models import Exists, OuterRef, QuerySet
from django.test import override_settings
from rest_framework.test import APIClient

from apps.accounts.models import Account, AuditEvent, ConsentRecord, Learner
from apps.accounts.services import provision_account
from apps.accounts.tests.test_review8 import (
    account_tuple,
    register_fake_erase_hook,
    tuple_metadata,
)
from apps.core.middleware import tenant_context
from apps.reference.models import RefCourseAccess, RefMembership, RefUser
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db(transaction=True)

API = "/api/v1"
PASSWORD = secrets.token_urlsafe(28)


@pytest.fixture(autouse=True)
def _settings(settings, monkeypatch):
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    hooks = sys.modules.get("apps.accounts.hooks")
    if hooks:
        monkeypatch.setattr(hooks, "_erase_learner_hook", None)


@pytest.fixture
def committed_enrollees():
    token = uuid.uuid4().hex[:12]
    course_id = f"E04-{token}"
    with tenant_context():
        RecordRepository().create_course(course_id, {
            "code": course_id, "title": {"ar": "E", "en": "E"}, "majorId": "E04-major",
            "openEnrollment": True,
        })
        accounts = []
        for label in ("owner", "noise"):
            ref_id = f"e04-{label}-{token}"
            RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id, name={})
            accounts.append(provision_account(
                email=f"{ref_id}@example.test", role="student", ref_user_id=ref_id,
                password=PASSWORD, courses=[]))
    return accounts[0], accounts[1], course_id


def account_keyed_sources():
    with tenant_context():
        return {
            "accounts": Account.objects.all(),
            "audit": AuditEvent.objects.filter(actor__isnull=False),
            "course_access": RefCourseAccess.objects.all(),
            "memberships": RefMembership.objects.all(),
            "users": RefUser.objects.all(),
        }


def join_leaks(learner):
    """xmin/xmax (and tableoid+ctid) matches between account-keyed rows and learner rows."""
    targets = {
        "learner": tuple_metadata(Learner.objects.filter(pk=learner.pk)),
        "consent": tuple_metadata(ConsentRecord.objects.filter(learner_id=learner.pk)),
    }
    leaks = {}
    with tenant_context():
        for source_name, source in account_keyed_sources().items():
            left = tuple_metadata(source)
            assert left.exists(), source_name
            for target_name, right in targets.items():
                assert right.exists(), target_name
                for left_column in ("row_xmin", "row_xmax"):
                    for right_column in ("row_xmin", "row_xmax"):
                        count = left.exclude(**{left_column: "0"}).annotate(
                            linked=Exists(right.exclude(**{right_column: "0"}).filter(
                                **{right_column: OuterRef(left_column)}))
                        ).filter(linked=True).count()
                        if count:
                            leaks[f"{source_name}->{target_name}:{left_column}={right_column}"] = count
                physical = left.annotate(linked=Exists(right.filter(
                    row_ctid=OuterRef("row_ctid"), row_tableoid=OuterRef("row_tableoid")))
                ).filter(linked=True).count()
                if physical:
                    leaks[f"{source_name}->{target_name}:tableoid+ctid"] = physical
    return leaks


def login(account):
    client = APIClient()
    client.force_login(account)
    return client


@pytest.mark.parametrize("policy", ["delink", "delete"])
def test_enroll_leaves_no_account_keyed_tuple_join_after_detachment(committed_enrollees, policy):
    assert not connection.in_atomic_block
    owner, noise, course_id = committed_enrollees
    assert login(noise).post(f"{API}/courses/{course_id}/enroll").status_code == 200
    client = login(owner)
    assert client.post(f"{API}/courses/{course_id}/enroll").status_code == 200
    before = account_tuple(owner)  # the learner FK's key-share lock is already in place
    assert client.post(f"{API}/courses/{course_id}/enroll").status_code == 200
    assert account_tuple(owner) == before  # a repeat enroll neither locks nor writes the account
    assert client.post(f"{API}/consent", {
        "course_id": course_id, "action": "accept", "form_version": settings.CONSENT_VERSION,
    }, format="json").status_code == 200
    learner = Learner.objects.get(account=owner, course_id=course_id)
    assert not join_leaks(learner)  # nothing links them even while the account is attached
    register_fake_erase_hook()
    with override_settings(WITHDRAWAL_POLICY=policy):
        withdrawn = client.post(f"{API}/consent", {
            "course_id": course_id, "action": "withdraw", "form_version": settings.CONSENT_VERSION,
        }, format="json")
    assert withdrawn.status_code == 200
    assert not connection.in_atomic_block
    if policy == "delink":
        learner.refresh_from_db()
        assert learner.account_id is None
        assert not join_leaks(learner)
    assert account_tuple(owner) == before


def test_concurrent_double_enroll_creates_one_access_row_and_one_learner(committed_enrollees):
    owner, _, course_id = committed_enrollees
    barrier = threading.Barrier(2, timeout=20)
    seen = threading.local()
    original_exists = QuerySet.exists

    def rendezvous_after_first_access_check(self):
        result = original_exists(self)
        if self.model is RefCourseAccess and not getattr(seen, "done", False):
            seen.done = True
            barrier.wait()  # both requests saw "no access yet" before either inserted
        return result

    statuses, errors = [], []

    def enroll():
        try:
            statuses.append(login(owner).post(f"{API}/courses/{course_id}/enroll").status_code)
        except Exception as exc:  # noqa: BLE001 - reported below, never swallowed
            errors.append(repr(exc))
        finally:
            connections.close_all()

    QuerySet.exists = rendezvous_after_first_access_check
    try:
        threads = [threading.Thread(target=enroll) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(60)
    finally:
        QuerySet.exists = original_exists
    assert not errors, errors
    assert statuses == [200, 200]
    with tenant_context():
        rows = RefCourseAccess.objects.filter(user_id=owner.ref_user_id, course_id=course_id)
        assert [(r.access_role, r.active) for r in rows] == [("student", True)]
    assert Learner.objects.filter(account=owner, course_id=course_id).count() == 1
