"""Idle background workers (apps.core.wake): no database needed."""

import pytest
from django.http import HttpResponse
from django.test import RequestFactory

from apps.core import wake
from apps.core.middleware import WakeWorkersMiddleware


@pytest.fixture
def wake_file(tmp_path, monkeypatch):
    path = tmp_path / "sub" / "wake"
    monkeypatch.setenv("NOTCH_WAKE_FILE", str(path))
    monkeypatch.setenv("NOTCH_IDLE_AFTER_SECONDS", "60")
    return path


class FakeClock:
    def __init__(self, hooks=None):
        self.now, self.hooks = 0.0, hooks or {}

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds
        hook = self.hooks.get(round(self.now))
        if hook:
            hook()


def idle_with(clock, pending=lambda: False):
    return wake.Idle(pending=pending, clock=clock.clock, sleep=clock.sleep)


def test_off_by_default_sleeps_plainly(monkeypatch):
    monkeypatch.delenv("NOTCH_WAKE_FILE", raising=False)
    monkeypatch.delenv("NOTCH_IDLE_AFTER_SECONDS", raising=False)
    clock = FakeClock()
    idle = idle_with(clock, pending=lambda: pytest.fail("must not query when disabled"))
    idle.active_at = -1000
    idle.nap(5)
    assert clock.now == 5
    wake.signal()  # no file configured: a no-op


def test_signal_creates_file_and_always_advances(wake_file):
    assert wake.stamp() == 0
    wake.signal()
    first = wake.stamp()
    wake.signal()
    assert wake_file.exists() and wake.stamp() > first > 0


def test_active_nap_returns_after_interval(wake_file):
    clock = FakeClock()
    idle_with(clock).nap(5)
    assert clock.now == 5


def test_quiet_and_nothing_pending_waits_for_signal(wake_file):
    clock = FakeClock({70: wake.signal})
    idle = idle_with(clock)
    idle.active_at = -61
    idle.nap(5)
    assert clock.now == 70
    assert not idle.quiet()


def test_pending_work_keeps_worker_active(wake_file):
    clock = FakeClock()
    asked = []
    idle = idle_with(clock, pending=lambda: asked.append(1) or True)
    idle.active_at = -61
    idle.nap(5)
    assert clock.now == 5 and asked == [1] and not idle.quiet()


def test_failing_pending_check_counts_as_busy(wake_file):
    clock = FakeClock()

    def broken():
        raise RuntimeError("database unavailable")

    idle = idle_with(clock, pending=broken)
    idle.active_at = -61
    idle.nap(5)
    assert clock.now == 5


def test_signal_cuts_active_nap_short(wake_file):
    clock = FakeClock({2: wake.signal})
    idle_with(clock).nap(5)
    assert clock.now == 2


@pytest.mark.parametrize("method, touched", [("get", False), ("head", False), ("post", True), ("put", True), ("delete", True)])
def test_middleware_wakes_on_unsafe_requests_only(wake_file, method, touched):
    middleware = WakeWorkersMiddleware(lambda request: HttpResponse("ok"))
    response = middleware(getattr(RequestFactory(), method)("/api/v1/anything"))
    assert response.status_code == 200
    assert wake_file.exists() is touched
