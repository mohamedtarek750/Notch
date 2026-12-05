from getpass import getpass

from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError
from django.views.decorators.debug import sensitive_variables

from apps.accounts.services import ROLES, provision_account


class Command(BaseCommand):
    help = "Staff-only provisioning of an account linked to an existing reference user."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True)
        parser.add_argument("--role", required=True, choices=sorted(ROLES))
        parser.add_argument("--ref-user-id", required=True)
        parser.add_argument("--course", action="append", default=[])

    @sensitive_variables()
    def handle(self, *args, **options):
        if options["role"] not in ROLES:
            raise CommandError("Invalid role.")
        password = getpass("Password: ")
        confirmation = getpass("Password again: ")
        if password != confirmation:
            raise CommandError("Passwords do not match.")
        try:
            account = provision_account(
                email=options["email"], role=options["role"], ref_user_id=options["ref_user_id"],
                password=password, courses=options["course"],
            )
        except ValidationError as exc:
            # Validators return developer messages; never emit their input values.
            raise CommandError("Account validation failed: " + "; ".join(exc.messages)) from None
        except IntegrityError:
            raise CommandError("Account already exists or reference link is invalid.") from None
        self.stdout.write(self.style.SUCCESS(f"Created account {account.pk}."))
