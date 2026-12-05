from django.core.management.base import BaseCommand

from apps.jobs.service import purge_expired


class Command(BaseCommand):
    help = "Blank payload and result of tutor_answer engine jobs past retain_until (D21). Run on a schedule."

    def handle(self, *args, **options):
        self.stdout.write(f"purged {purge_expired()} engine job(s)")
