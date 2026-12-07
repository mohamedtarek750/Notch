from django.core.management.base import BaseCommand

from apps.learning.teaching import purge_ended_terms


class Command(BaseCommand):
    help = "Delete teaching conversations of courses whose academic term has ended. Runs at server start."

    def handle(self, *args, **options):
        self.stdout.write(f"deleted {purge_ended_terms()} teaching session(s) from ended terms")
