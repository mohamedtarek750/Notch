import io
import json
import os
import secrets
import subprocess
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.apps import apps
from django.conf import settings
from django.contrib.auth.hashers import MD5PasswordHasher, make_password
from django.core.management import call_command
from django.db import close_old_connections
from django.test import override_settings
from django.utils import timezone
from rest_framework.exceptions import ParseError, ValidationError

from apps.accounts.models import Account, LoginThrottle
from apps.accounts.parsers import BoundedJSONParser
from apps.accounts.serializers import forbidden_keys
from apps.core.middleware import tenant_context
from apps.reference.models import RefMembership, RefUser

from .test_accounts import Secret, client_for


@pytest.mark.parametrize("depth", [1200, 100000])
@pytest.mark.parametrize("endpoint", ["login", "preferences", "consent", "data"])
def test_deep_json_is_rejected_before_validation_or_domain_work(depth, endpoint):
    result = subprocess.run([
        sys.executable, "-m", "apps.accounts.tests.deep_json_worker", str(depth), endpoint,
    ], env=os.environ.copy(), capture_output=True, text=True, timeout=30)
    assert result.returncode == 0, result.stdout
    assert result.stdout.strip() == "400 validation_error"


def test_programmatic_payload_depth_is_bounded_before_d9_check():
    root = {"email": "not-stored"}
    node = root
    for _ in range(1200):
        node["a"] = {}
        node = node["a"]
    with pytest.raises(ValidationError):
        forbidden_keys(root)


def test_encoded_deep_json_is_rejected_before_the_json_decoder():
    prefix = json.dumps({"quoted": '"'})[:-1]
    raw = (prefix + ',"a":' + '{"a":' * 1200 + '1' + '}' * 1201).encode("utf-16")
    with patch("rest_framework.parsers.json.load", side_effect=AssertionError("Decoder must not process excessive depth.")):
        with pytest.raises(ParseError):
            BoundedJSONParser().parse(io.BytesIO(raw), parser_context={"encoding": "utf-16"})


def test_unknown_json_encoding_returns_a_parse_error():
    with pytest.raises(ParseError):
        BoundedJSONParser().parse(io.BytesIO(b"{}"), parser_context={"encoding": "not-a-real-encoding"})


_hash_barrier = None
HASH_DELAY_SECONDS = 0.5


class CoordinatedHasher(MD5PasswordHasher):
    """Test-only deterministic verification cost, independent of host CPU speed."""

    algorithm = "r4_coordinated_md5"

    def verify(self, password, encoded):
        # All distinct users must enter verification before any can finish it.
        _hash_barrier.wait(timeout=12)
        time.sleep(HASH_DELAY_SECONDS)
        return super().verify(password, encoded)


@pytest.mark.django_db(transaction=True)
def test_fifty_valid_users_share_ip_without_a_shared_lock_during_hashing():
    global _hash_barrier
    _hash_barrier = threading.Barrier(50)
    password = Secret(secrets.token_urlsafe(28))
    prefix = f"r4-{uuid.uuid4().hex}"
    reference_ids = [f"{prefix}-{number}" for number in range(50)]
    accounts = []
    config = ["apps.accounts.tests.test_review4.CoordinatedHasher"]
    try:
        with override_settings(PASSWORD_HASHERS=config):
            encoded = make_password(password)
            with tenant_context():
                for number, ref_id in enumerate(reference_ids):
                    RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id,
                                           name={"ar": "حساب", "en": "Account"})
                    RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id, role="student")
                    accounts.append(Account.objects.create(
                        university_email=f"{number}-{prefix}@example.test", ref_user_id=ref_id,
                        password=encoded, display_name_ar="حساب", display_name_en="Account",
                    ))

            def login(account):
                close_old_connections()
                try:
                    client = client_for()
                    client.raise_request_exception = False
                    return client.post("/api/v1/auth/login", {
                        "email": account.university_email, "password": password,
                    }, format="json", REMOTE_ADDR="127.0.0.44").status_code
                finally:
                    close_old_connections()

            start = time.monotonic()
            with ThreadPoolExecutor(max_workers=50) as pool:
                statuses = list(pool.map(login, accounts))
            elapsed = time.monotonic() - start
            assert statuses == [200] * 50
            assert elapsed < 50 * HASH_DELAY_SECONDS / 2
    finally:
        with tenant_context():
            RefMembership.objects.filter(user_id__in=reference_ids).delete()
            RefUser.objects.filter(id__in=reference_ids).delete()


@pytest.mark.django_db
def test_expired_throttle_state_is_purged_and_live_state_kept():
    reservation = apps.get_model("accounts", "LoginReservation")
    now = timezone.now()
    old = now - timedelta(seconds=settings.LOGIN_FAILURE_WINDOW_SECONDS + 60)
    expired = LoginThrottle.objects.create(key="a" * 64, failures=5, window_started_at=old)
    live = LoginThrottle.objects.create(key="b" * 64, failures=3, window_started_at=now)
    expired_reservation = reservation.objects.create(ip_key="c" * 64, created_at=old)
    live_reservation = reservation.objects.create(ip_key="c" * 64, created_at=now)
    call_command("purge_login_throttles", stdout=io.StringIO())
    assert not LoginThrottle.objects.filter(pk=expired.pk).exists()
    assert LoginThrottle.objects.get(pk=live.pk).failures == 3
    assert not reservation.objects.filter(pk=expired_reservation.pk).exists()
    assert reservation.objects.filter(pk=live_reservation.pk).exists()
    assert LoginThrottle._meta.get_field("window_started_at").db_index


@pytest.mark.django_db
def test_malformed_admin_password_uuid_returns_404(identities):
    staff = identities["instructor"]
    staff.is_staff = staff.is_superuser = True
    staff.save(update_fields=["is_staff", "is_superuser"])
    response = client_for(staff).get("/admin/accounts/account/not-a-valid-uuid/password/")
    assert response.status_code == 404
