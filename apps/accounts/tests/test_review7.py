import io
import itertools
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from datetime import timezone as datetime_timezone
from unittest.mock import patch

import pytest
from django.conf import settings
from django.core.management import call_command
from django.db import (
    DatabaseError,
    IntegrityError,
    close_old_connections,
    connection,
    models,
    transaction,
)
from django.db.migrations.executor import MigrationExecutor
from django.db.models import OuterRef, Subquery
from django.db.models.functions import TruncDay
from django.test import override_settings
from django.utils import timezone
from rest_framework.exceptions import Throttled

from apps.accounts import api
from apps.accounts.models import (
    Account,
    AuditEvent,
    ConsentRecord,
    Learner,
    LoginFailureGuard,
    LoginReservation,
)
from apps.accounts.services import accept_consent, withdraw_consent
from apps.accounts.throttling import login_attempt
from apps.core.middleware import tenant_context
from apps.reference.models import RefCourseAccess, RefMembership, RefUser

from .test_accounts import Secret, client_for
from .test_review6 import admin_client, admin_payload

pytestmark = pytest.mark.django_db


def v4(number):
    return uuid.UUID(int=number, version=4)


def test_consent_proof_and_audits_use_utc_days_and_no_actor(identities):
    account = identities["student"]
    timestamp = datetime(2030, 1, 2, 0, 30, 12, 345678, tzinfo=datetime_timezone(timedelta(hours=3)))
    day = datetime(2030, 1, 1, tzinfo=UTC)
    with patch("apps.accounts.services.timezone.now", return_value=timestamp):
        accept_consent(account, "T03-A", settings.CONSENT_VERSION)
        withdraw_consent(account, "T03-A", settings.CONSENT_VERSION)
    proof = ConsentRecord.objects.get(course_id="T03-A")
    assert proof.consented_at == proof.withdrawn_at == day
    rows = list(AuditEvent.objects.filter(action__in=["consent.accept", "consent.withdraw"]))
    assert len(rows) == 2
    assert all(row.actor_id is None and row.occurred_at == day for row in rows)
    assert all(row.entity == "course" and row.entity_id == "T03-A" and row.policy == "delink" for row in rows)


def test_consent_audit_database_constraint_blocks_bulk_identity_leak(identities):
    with pytest.raises(IntegrityError), transaction.atomic():
        AuditEvent.objects.bulk_create([AuditEvent(
            actor=identities["student"], action="consent.accept", entity="course", entity_id="T03-A",
            occurred_at=timezone.now(),
        )])


def test_consent_timestamp_database_constraint_blocks_precision(identities):
    accept_consent(identities["student"], "T03-A", settings.CONSENT_VERSION)
    with pytest.raises(IntegrityError), transaction.atomic():
        ConsentRecord.objects.filter(course_id="T03-A").update(consented_at=timezone.now())


def test_delink_join_probes_cannot_determine_account_learner_pairs(identities, password):
    # Deliberately independent v4 orderings make ascending/reverse-rank guesses
    # wrong, even if account creation order is known to the observer.
    owners = []
    truth = set()
    learner_numbers = [30, 10, 40, 20]
    proof_numbers = [330, 310, 340, 320]
    noon = timezone.now().astimezone(UTC).replace(hour=12, minute=0, second=0, microsecond=0)
    with tenant_context():
        for index in range(4):
            ref_id = f"d26-cohort-{index}"
            RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id,
                                   name={"ar": "حساب", "en": "Account"})
            RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id, role="student")
            RefCourseAccess.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id,
                                           course_id="T03-A", access_role="student")
            account = Account.objects.create_user(
                university_email=f"d26-{index}@example.test", password=password, ref_user_id=ref_id,
                id=v4(100 + index), last_login=noon,
            )
            AuditEvent.objects.create(id=v4(410 + index), actor=account, action="account.create",
                                       entity="account", entity_id=str(account.pk), occurred_at=noon)
            learner = Learner.objects.create(learner_id=v4(learner_numbers[index]), account=account, course_id="T03-A")
            with patch.object(ConsentRecord._meta.pk, "get_default", return_value=v4(proof_numbers[index])):
                accept_consent(account, "T03-A", settings.CONSENT_VERSION)
            withdraw_consent(account, "T03-A", settings.CONSENT_VERSION)
            owners.append(account.pk)
            truth.add((account.pk, learner.pk))
    proofs = ConsentRecord.objects.filter(learner_id__in=[pair[1] for pair in truth])

    # ORM equivalent of review4 section B2's course + timestamp-within-1s join.
    near_actor = AuditEvent.objects.filter(
        action="consent.withdraw", entity_id=OuterRef("course_id"), actor_id__isnull=False,
        occurred_at__gt=OuterRef("withdrawn_at") - timedelta(seconds=1),
        occurred_at__lt=OuterRef("withdrawn_at") + timedelta(seconds=1),
    ).values("actor_id")[:1]
    assert not proofs.annotate(recovered=Subquery(near_actor)).filter(recovered__isnull=False).exists()

    # Coarse-day and entity equality cannot reintroduce an actor to consent audits.
    day_actor = AuditEvent.objects.filter(
        action__in=["consent.accept", "consent.withdraw"], actor_id__isnull=False,
        entity_id=OuterRef("course_id"),
    ).annotate(day=TruncDay("occurred_at", tzinfo=UTC)).filter(day=OuterRef("withdrawn_at")).values("actor_id")[:1]
    assert not proofs.annotate(recovered=Subquery(day_actor)).filter(recovered__isnull=False).exists()
    ids = {str(pair[1]) for pair in truth}
    assert not AuditEvent.objects.filter(actor_id__in=owners, entity_id__in=ids).exists()

    # Broader account-keyed day joins yield the whole cohort, not unique links.
    actor_days = list(AuditEvent.objects.filter(actor_id__in=owners).annotate(
        day=TruncDay("occurred_at", tzinfo=UTC),
    ).values_list("actor_id", "day"))
    for proof in proofs:
        candidates = {actor for actor, day in actor_days if day == proof.withdrawn_at}
        assert candidates == set(owners)
    assert len(list(itertools.permutations(owners))) == 24

    # No serial/sequence IDs, shared UUIDs or UUID-rank recovery.
    for model in (Account, AuditEvent, ConsentRecord):
        assert isinstance(model._meta.pk, models.UUIDField)
        assert not any(isinstance(field, models.AutoField) for field in model._meta.local_fields)
    assert all(row.pk.version == 4 for row in proofs)
    proof_rows = list(proofs.order_by("pk"))
    for reverse_accounts, reverse_proofs in itertools.product([False, True], repeat=2):
        account_order = sorted(owners, reverse=reverse_accounts)
        proof_order = list(reversed(proof_rows)) if reverse_proofs else proof_rows
        guesses = set(zip(account_order, [row.learner_id for row in proof_order], strict=True))
        assert not guesses.intersection(truth)
    assert not Learner.objects.filter(pk__in=[pair[1] for pair in truth], account__isnull=False).exists()


@pytest.mark.parametrize("hops,forwarded,expected", [
    (0, "198.51.100.99", "192.0.2.9"),
    (1, "203.0.113.1, 198.51.100.8", "198.51.100.8"),
    (1, "203.0.113.99, 198.51.100.8", "198.51.100.8"),
    (2, "203.0.113.99, 198.51.100.8, 192.0.2.1", "198.51.100.8"),
    (2, "198.51.100.8", "192.0.2.9"),
    (1, "invalid", "192.0.2.9"), (1, "", "192.0.2.9"), (1, None, "192.0.2.9"),
    (2, "invalid, 192.0.2.1", "192.0.2.9"),
])
def test_trusted_proxy_ip_selection(hops, forwarded, expected):
    from apps.accounts.throttling import client_ip
    meta = {"REMOTE_ADDR": "192.0.2.9"}
    if forwarded is not None:
        meta["HTTP_X_FORWARDED_FOR"] = forwarded
    with override_settings(TRUSTED_PROXY_HOPS=hops):
        assert client_ip(type("Request", (), {"META": meta})()) == expected


@pytest.mark.parametrize("hops", [1, 2])
def test_admin_and_api_use_the_same_trusted_client_ip(identities, password, hops):
    staff = identities["instructor"]
    staff.is_staff = True
    staff.save(update_fields=["is_staff"])
    proxy = "192.0.2.50"
    tail = ", 192.0.2.60" if hops == 2 else ""
    with override_settings(TRUSTED_PROXY_HOPS=hops):
        for index in range(settings.LOGIN_MAX_FAILURES):
            response = client_for().post("/api/v1/auth/login", {
                "email": staff.university_email, "password": Secret("invalid-test-credential"),
            }, format="json", REMOTE_ADDR=proxy,
                HTTP_X_FORWARDED_FOR=f"203.0.113.{index}, 198.51.100.8{tail}")
            assert response.status_code == 401
        blocked = admin_client()
        response = blocked.post("/admin/login/", admin_payload(blocked, staff.university_email, password),
                                REMOTE_ADDR=proxy, HTTP_X_FORWARDED_FOR=f"203.0.113.200, 198.51.100.8{tail}")
        assert response.status_code == 429
        distinct = admin_client()
        response = distinct.post("/admin/login/", admin_payload(distinct, staff.university_email, password),
                                 REMOTE_ADDR=proxy, HTTP_X_FORWARDED_FOR=f"203.0.113.200, 198.51.100.9{tail}")
        assert response.status_code == 302


def test_successful_authentication_has_no_ip_reservation_during_or_after_verification(identities, password):
    original = api.authenticate

    def verify(*args, **kwargs):
        assert LoginReservation.objects.count() == 0
        return original(*args, **kwargs)

    with override_settings(LOGIN_IP_MAX_FAILURES=1):
        with patch("apps.accounts.api.authenticate", side_effect=verify):
            for _ in range(3):
                response = client_for().post("/api/v1/auth/login", {
                    "email": identities["student"].university_email, "password": password,
                }, format="json")
                assert response.status_code == 200
    assert LoginReservation.objects.count() == 0


@pytest.mark.django_db(transaction=True)
def test_concurrent_ip_failures_cannot_publish_beyond_the_hard_cap():
    barrier = threading.Barrier(6)

    def fail(index):
        close_old_connections()
        try:
            try:
                with login_attempt(f"d26-concurrent-{index}@example.test", "127.0.0.71"):
                    barrier.wait(timeout=10)
                return 401
            except Throttled:
                return 429
        finally:
            close_old_connections()

    with override_settings(LOGIN_IP_MAX_FAILURES=3):
        with ThreadPoolExecutor(max_workers=6) as pool:
            statuses = list(pool.map(fail, range(6)))
    assert statuses.count(401) == 3 and statuses.count(429) == 3
    assert LoginReservation.objects.count() == 3


@pytest.mark.parametrize("profile", ["student", "instructor", "advisor", "inactive", "missing"])
@pytest.mark.parametrize("grant", ["inactive", "deleted", "instructor"])
def test_owned_consent_visible_and_withdrawable_after_reference_changes(identities, profile, grant):
    account = identities["student"]
    accept_consent(account, "T03-A", settings.CONSENT_VERSION)
    with tenant_context():
        membership = RefMembership.objects.filter(user_id=account.ref_user_id)
        if profile == "missing":
            membership.delete()
        elif profile == "inactive":
            membership.update(active=False)
        else:
            membership.update(role=profile)
        access = RefCourseAccess.objects.filter(user_id=account.ref_user_id, course_id="T03-A")
        if grant == "deleted":
            access.delete()
        elif grant == "inactive":
            access.update(active=False)
        else:
            access.update(access_role="instructor")
    client = client_for(account)
    response = client.get("/api/v1/me")
    assert response.status_code == 200
    course = response.json()["courses"][0]
    assert course["course_id"] == "T03-A" and course["consent"] == "active"
    if grant == "deleted":
        assert course["access_role"] == "student" and not course["can_review"] and not course["can_publish"]
    response = client.post("/api/v1/consent", {
        "course_id": "T03-A", "action": "withdraw", "form_version": settings.CONSENT_VERSION,
    }, format="json")
    assert response.status_code == 200
    assert ConsentRecord.objects.get(course_id="T03-A").status == "withdrawn"
    assert client.post("/api/v1/consent", {
        "course_id": "T03-A", "action": "accept", "form_version": settings.CONSENT_VERSION,
    }, format="json").status_code == 404


def test_withdrawal_without_an_owned_learner_is_404(identities):
    response = client_for(identities["other"]).post("/api/v1/consent", {
        "course_id": "T03-A", "action": "withdraw", "form_version": settings.CONSENT_VERSION,
    }, format="json")
    assert response.status_code == 404


@pytest.mark.django_db(transaction=True)
def test_parallel_successes_do_not_wait_for_failed_ip_publication():
    from apps.accounts import throttling

    locked = threading.Event()
    release = threading.Event()
    original = throttling._publish_failure

    def paused_failure(key):
        original(key)
        locked.set()
        assert release.wait(timeout=10)

    def attempt(index, successful):
        close_old_connections()
        try:
            with login_attempt(f"d26-lock-{index}@example.test", "127.0.0.81") as result:
                result.succeeded = successful
        finally:
            close_old_connections()

    with override_settings(LOGIN_IP_MAX_FAILURES=1), patch.object(throttling, "_publish_failure", paused_failure):
        with ThreadPoolExecutor(max_workers=5) as pool:
            failure = pool.submit(attempt, 0, False)
            try:
                assert locked.wait(timeout=10)
                successes = [pool.submit(attempt, index, True) for index in range(1, 5)]
                for result in successes:
                    result.result(timeout=5)
                assert LoginReservation.objects.count() == 0  # The failed transaction is uncommitted.
            finally:
                release.set()
            failure.result(timeout=10)
    assert LoginReservation.objects.count() == 1


def test_failure_publication_guard_cleanup():
    old = timezone.now() - timedelta(seconds=settings.LOGIN_FAILURE_WINDOW_SECONDS + 1)
    expired = LoginFailureGuard.objects.create(key="7" * 64, updated_at=old)
    live = LoginFailureGuard.objects.create(key="8" * 64)
    call_command("purge_login_throttles", stdout=io.StringIO())
    assert not LoginFailureGuard.objects.filter(pk=expired.pk).exists()
    assert LoginFailureGuard.objects.filter(pk=live.pk).exists()


class RollBackMigrationProbe(Exception):
    pass


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("legacy", [False, True])
def test_d26_migration_preserves_legacy_rows_and_append_only_trigger(legacy):
    before = ("accounts", "0005_alter_loginthrottle_window_started_at_and_more")
    after = ("accounts", "0006_loginfailureguard_auditevent_policy_and_more")
    executor = MigrationExecutor(connection)
    executor.migrate([before])
    historical = executor.loader.project_state([before]).apps
    OldAccount = historical.get_model("accounts", "Account")
    OldAudit = historical.get_model("accounts", "AuditEvent")
    try:
        try:
            with transaction.atomic():
                if legacy:
                    account = OldAccount.objects.create(university_email="legacy@example.test", ref_user_id="legacy")
                    timestamp = timezone.now()
                    row = OldAudit.objects.create(actor=account, action="consent.withdraw", entity="course",
                                                  entity_id="T03-A", occurred_at=timestamp)
                    with pytest.raises(RuntimeError, match="^legacy consent audit rows found; reset this development database$"):
                        MigrationExecutor(connection).migrate([after])
                    saved = OldAudit.objects.get(pk=row.pk)
                    assert saved.actor_id == account.pk and saved.occurred_at == timestamp
                    for mutation in (lambda: OldAudit.objects.filter(pk=row.pk).update(entity_id="T03-B"),
                                     lambda: OldAudit.objects.filter(pk=row.pk).delete()):
                        with pytest.raises(DatabaseError, match="append-only"), transaction.atomic():
                            mutation()
                    assert OldAudit.objects.get(pk=row.pk).entity_id == "T03-A"
                else:
                    MigrationExecutor(connection).migrate([after])
                    assert not AuditEvent.objects.exists()
                raise RollBackMigrationProbe
        except RollBackMigrationProbe:
            pass
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
