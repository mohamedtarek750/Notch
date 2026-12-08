from django.core.management.base import BaseCommand
from django.db import close_old_connections

from apps.core.wake import Idle
from apps.knowledge.publication import run_publication_pass


class Command(BaseCommand):
    help = "Process durable graph and question-bank publication work."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true")
        parser.add_argument("--kind", choices=("graph", "bank"))

    def handle(self, *args, **options):
        # Publication follows requests and engine work, both of which touch the wake file. The idle
        # window (NOTCH_IDLE_AFTER_SECONDS) covers its retries and the five-minute reconcile pass,
        # so nothing else keeps this loop querying (apps.core.wake).
        idle = Idle()
        while True:
            close_old_connections()
            run_publication_pass(options["kind"])
            if options["once"]:
                return
            idle.nap(5)
