import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from apps.knowledge.publication import run_publication_pass


class Command(BaseCommand):
    help = "Process durable graph and question-bank publication work."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true")
        parser.add_argument("--kind", choices=("graph", "bank"))

    def handle(self, *args, **options):
        while True:
            close_old_connections()
            run_publication_pass(options["kind"])
            if options["once"]:
                return
            time.sleep(5)
