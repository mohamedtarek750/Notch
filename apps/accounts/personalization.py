"""Phase 7: automatic personalization from counted explicit choices (D-LS1).

What is stored: per account, how many times each value was explicitly chosen in a lesson (a style, a level
of detail, an explanation language, an activity) and the UTC day of the last choice. Nothing else: no
durations, no answers, no prompts, no inferred learning style.

How it is used: for style, detail and language, a value becomes the learned lesson default once it was
chosen at least LEARN_AFTER times and more often than any other value. The learner sees every count, can
turn this off (nothing is recorded or used), lock a key to their own answer, and reset what was learned.
"""

from django.db import transaction
from django.db.models import F
from django.utils import timezone

from .models import Preference, PreferenceSignal

SIGNALS = {
    "style": ("analogy", "step_by_step", "worked_example", "real_world", "summary"),
    "detail": ("brief", "standard", "detailed"),
    "language": ("en", "ar"),
    "activity": ("lab", "checkpoint", "understanding_check"),
}
LEARNABLE = ("style", "detail", "language")
# Provisional: the smallest number of explicit choices before a value becomes the learned default.
LEARN_AFTER = 3
POLICY_VERSION = "ls-counts-v1"


def settings_for(account):
    row = Preference.objects.filter(account=account).first()
    return (row.auto_personalization, list(row.personalization_locks)) if row else (True, [])


def learned_defaults(signals, automatic, locks):
    """The learned default per learnable key: the clear favourite with at least LEARN_AFTER choices."""
    if not automatic:
        return {}
    learned = {}
    for key in LEARNABLE:
        if key in locks:
            continue
        counts = sorted(((s.count, s.value) for s in signals if s.signal == key), reverse=True)
        if counts and counts[0][0] >= LEARN_AFTER and (len(counts) == 1 or counts[0][0] > counts[1][0]):
            learned[key] = counts[0][1]
    return learned


def personalization_for(account):
    automatic, locks = settings_for(account)
    signals = list(PreferenceSignal.objects.filter(account=account).order_by("signal", "-count", "value"))
    return {
        "automatic": automatic,
        "locks": locks,
        "signals": [{"signal": s.signal, "value": s.value, "count": s.count, "last_day": s.last_day.isoformat()}
                    for s in signals],
        "learned": learned_defaults(signals, automatic, locks),
        "learn_after": LEARN_AFTER,
        "policy_version": POLICY_VERSION,
    }


@transaction.atomic
def record_choice(account, signal, value):
    """Count one explicit choice. Returns False (and stores nothing) while automatic personalization is off."""
    automatic, _ = settings_for(account)
    if not automatic:
        return False
    today = timezone.now().date()
    row, created = PreferenceSignal.objects.select_for_update().get_or_create(
        account=account, signal=signal, value=value, defaults={"count": 1, "last_day": today})
    if not created:
        PreferenceSignal.objects.filter(pk=row.pk).update(count=F("count") + 1, last_day=today)
    return True


@transaction.atomic
def save_settings(account, data):
    row, _ = Preference.objects.select_for_update().get_or_create(account=account)
    if "automatic" in data:
        row.auto_personalization = data["automatic"]
    if "locks" in data:
        row.personalization_locks = sorted(set(data["locks"]))
    row.save(update_fields=["auto_personalization", "personalization_locks"])


def reset(account):
    PreferenceSignal.objects.filter(account=account).delete()
