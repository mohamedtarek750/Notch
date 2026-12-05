from datetime import UTC

from django.utils import timezone

CONSENT_AUDIT_ACTIONS = ("consent.accept", "consent.withdraw")
WITHDRAWAL_POLICIES = ("delink", "retain", "delete")


def utc_day(value=None):
    value = value or timezone.now()
    if timezone.is_naive(value):
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
