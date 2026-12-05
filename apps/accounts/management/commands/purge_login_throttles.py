from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import LoginFailureGuard, LoginReservation, LoginThrottle


class Command(BaseCommand):
    help = "Purge expired pair counters, failed outcomes and publication guards, skipping locked rows."

    def handle(self, *args, **options):
        cutoff = timezone.now() - timedelta(seconds=settings.LOGIN_FAILURE_WINDOW_SECONDS)
        total = 0
        for model, field in [
            (LoginThrottle, "window_started_at"), (LoginReservation, "created_at"), (LoginFailureGuard, "updated_at"),
        ]:
            while True:
                with transaction.atomic():
                    ids = list(model.objects.select_for_update(skip_locked=True).filter(
                        **{f"{field}__lte": cutoff},
                    ).order_by(field).values_list("pk", flat=True)[:1000])
                    if ids:
                        total += model.objects.filter(pk__in=ids).delete()[0]
                if len(ids) < 1000:
                    break
        self.stdout.write(f"Purged {total} expired login throttle rows.")
