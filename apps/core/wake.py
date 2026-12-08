"""Let the background workers stop querying the database while the site is idle.

A scale-to-zero database (the hosted Neon test database) suspends only after a few minutes with no
queries. Workers that poll every few seconds keep it awake all day and use up its free allowance.

Two settings, both off by default (then the workers poll exactly as before):

- ``NOTCH_WAKE_FILE``: a file shared by the processes of one container. Touching it wakes the workers.
  Unsafe API requests (anything but GET/HEAD/OPTIONS) touch it, and so does the engine after it
  finishes work.
- ``NOTCH_IDLE_AFTER_SECONDS``: once this long has passed with no wake signal, no work done and nothing
  pending, a worker checks only the wake file (no database query) until the file changes.
"""

import os
import time
from pathlib import Path

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS", "TRACE"})


def wake_file() -> str:
    return os.getenv("NOTCH_WAKE_FILE", "")


def idle_after() -> float:
    try:
        return max(0.0, float(os.getenv("NOTCH_IDLE_AFTER_SECONDS", "0") or 0))
    except ValueError:
        return 0.0


def signal() -> None:
    """Wake every worker that shares the wake file. Never raises."""
    path = wake_file()
    if not path:
        return
    try:
        target = Path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        previous = stamp()
        target.touch()
        # Always move the time forward, so two signals close together still read as a change.
        moment = max(time.time_ns(), previous + 1_000_000)
        os.utime(target, ns=(moment, moment))
    except OSError:
        pass


def stamp() -> int:
    path = wake_file()
    if not path:
        return 0
    try:
        return os.stat(path).st_mtime_ns
    except OSError:
        return 0


class Idle:
    """Tracks when a worker loop may stop querying the database.

    ``pending`` is asked once before the worker goes idle; while it reports work the worker stays
    active, so retries and running builds are never left behind.
    """

    def __init__(self, pending=lambda: False, clock=time.monotonic, sleep=time.sleep):
        self.pending, self.clock, self.sleep = pending, clock, sleep
        self.seen = stamp()
        self.active_at = clock()

    def enabled(self) -> bool:
        return bool(wake_file()) and idle_after() > 0

    def note(self, worked) -> None:
        if worked:
            self.active_at = self.clock()

    def woken(self) -> bool:
        current = stamp()
        changed = current != self.seen
        self.seen = current
        if changed:
            self.active_at = self.clock()
        return changed

    def quiet(self) -> bool:
        return self.clock() - self.active_at >= idle_after()

    def nap(self, interval: float) -> None:
        """Sleep before the next pass: ``interval`` seconds while active (a wake signal cuts it short);
        when idle and nothing is pending, until the wake file changes."""
        if not self.enabled():
            self.sleep(interval)
            return
        waited = 0.0
        while True:
            step = min(1.0, interval)
            self.sleep(step)
            waited += step
            if self.woken():
                return
            if waited < interval:
                continue
            if not self.quiet():
                return
            try:
                busy = self.pending()
            except Exception:
                busy = True
            if busy:
                self.active_at = self.clock()
                return
            break
        while not self.woken():
            self.sleep(1.0)
