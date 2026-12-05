"""Durable login admission shared by workers using the application database.

Only a pair row is locked through hashing. IP failure counts are checked before
verification; a shared IP guard is acquired only after a failed verification to
publish its result atomically. Concurrent overflow returns 429. Already-admitted
hashes may finish in flight (bounded by server worker count), so evaluated checks
may exceed the cap by that in-flight count. Successful verification never takes
the shared guard or publishes IP state; stored failures never exceed the cap.
Failures return normally to commit under ATOMIC_REQUESTS. HMAC keys store no email
or IP. Cache eviction cannot clear this state.
Run purge_login_throttles periodically to remove expired state.
"""

import math
import time
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address, ip_network

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import transaction
from django.db.models import Count, F, Min
from django.utils.crypto import salted_hmac
from rest_framework.exceptions import Throttled

from .models import LoginFailureGuard, LoginReservation, LoginThrottle


def _key(scope, value):
    return salted_hmac(f"accounts.login.{scope}", value, algorithm="sha256").hexdigest()


def validate_login_settings():
    for name, default in [("LOGIN_MAX_FAILURES", 5), ("LOGIN_IP_MAX_FAILURES", 50), ("LOGIN_FAILURE_WINDOW_SECONDS", 900)]:
        value = getattr(settings, name, default)
        if not isinstance(value, int) or isinstance(value, bool) or value <= 0:
            raise ImproperlyConfigured(f"{name} must be a positive integer.")
    _trusted_proxy_hops()


def _trusted_proxy_hops():
    hops = getattr(settings, "TRUSTED_PROXY_HOPS", 0)
    if not isinstance(hops, int) or isinstance(hops, bool) or hops < 0:
        raise ImproperlyConfigured("TRUSTED_PROXY_HOPS must be a non-negative integer.")
    return hops


def client_ip(request):
    meta = request.META if request is not None else {}
    remote = meta.get("REMOTE_ADDR", "")
    hops = _trusted_proxy_hops()
    if hops == 0:
        return remote
    forwarded = meta.get("HTTP_X_FORWARDED_FOR", "")
    if not isinstance(forwarded, str):
        return remote
    entries = forwarded.split(",")
    if len(entries) < hops:
        return remote
    try:
        # Only the configured trusted suffix matters; client-supplied prefixes
        # cannot change the selected hop or force a fallback.
        trusted = [ip_address(value.strip()) for value in entries[-hops:]]
    except ValueError:
        return remote
    return str(trusted[0])


def throttle_network(ip):
    try:
        address = ip_address(ip)
    except ValueError:
        return ip
    if address.version == 4:
        return ip
    if address.ipv4_mapped:
        return str(address.ipv4_mapped)
    return str(ip_network(f"{address}/64", strict=False))


def _reserve(key, limit):
    row, _ = LoginThrottle.objects.select_for_update().get_or_create(key=key)
    now = time.time()
    window = settings.LOGIN_FAILURE_WINDOW_SECONDS
    until = row.window_started_at.timestamp() + window
    if now >= until:
        row.failures = 0
        row.window_started_at = datetime.fromtimestamp(now, UTC)
        row.save(update_fields=["failures", "window_started_at"])
        until = now + window
    if row.failures >= limit:
        raise Throttled(wait=max(1, math.ceil(until - now)), detail="Login failure limit reached.")
    LoginThrottle.objects.filter(pk=row.pk).update(failures=F("failures") + 1)
    return row


@dataclass
class LoginAttempt:
    succeeded: bool = False


def _check_ip_cap(ip_key):
    now = time.time()
    timestamp = datetime.fromtimestamp(now, UTC)
    cutoff = timestamp - timedelta(seconds=settings.LOGIN_FAILURE_WINDOW_SECONDS)
    failures = LoginReservation.objects.filter(ip_key=ip_key, created_at__gt=cutoff).aggregate(
        total=Count("id"), oldest=Min("created_at"),
    )
    if failures["total"] >= getattr(settings, "LOGIN_IP_MAX_FAILURES", 50):
        until = failures["oldest"].timestamp() + settings.LOGIN_FAILURE_WINDOW_SECONDS
        raise Throttled(wait=max(1, math.ceil(until - now)), detail="Login failure limit reached.")
    return timestamp


def _publish_failure(ip_key):
    # This shared lock is never acquired before/during password verification.
    guard, _ = LoginFailureGuard.objects.select_for_update().get_or_create(key=ip_key)
    timestamp = _check_ip_cap(ip_key)
    guard.updated_at = timestamp
    guard.save(update_fields=["updated_at"])
    LoginReservation.objects.create(ip_key=ip_key, created_at=timestamp)


@contextmanager
def login_attempt(email, ip):
    """Serialize pair verification and atomically publish failed outcomes afterward."""
    validate_login_settings()
    ip = throttle_network(ip)
    with transaction.atomic():
        ip_key = _key("ip", ip)
        _check_ip_cap(ip_key)
        pair_row = _reserve(_key("pair", f"{email.strip().casefold()}\0{ip}"), settings.LOGIN_MAX_FAILURES)
        attempt = LoginAttempt()
        yield attempt
        if attempt.succeeded:
            LoginThrottle.objects.filter(pk=pair_row.pk).update(failures=0)
        else:
            _publish_failure(ip_key)
