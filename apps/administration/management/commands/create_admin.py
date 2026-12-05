"""Create (or upgrade) a local Admin Portal administrator. The password is read from a prompt or
NOTCH_ADMIN_PASSWORD; it is never stored in the repository or printed.

  docker compose run --rm app python manage.py create_admin --email admin@notch.test --name "Notch Admin"
"""

import os
import secrets
from getpass import getpass

from django.contrib.auth.models import Group
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.views.decorators.debug import sensitive_variables

from apps.accounts.models import Account
from apps.accounts.services import audit, create_reference_user
from apps.administration.models import GROUPS
from apps.administration.services import ensure_groups
from apps.core.middleware import tenant_context
from apps.reference.models import RefUser


class Command(BaseCommand):
    help = "Create an Admin Portal administrator (staff account in an admin group)."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True)
        parser.add_argument("--name", default="Notch Administrator")
        parser.add_argument("--name-ar", default="")
        parser.add_argument("--group", default="Super Admin", choices=sorted(GROUPS))
        parser.add_argument("--superuser", action="store_true", help="Also make the account a Django superuser.")

    @sensitive_variables()
    def handle(self, *args, **options):
        email = options["email"].strip().casefold()
        password = os.environ.get("NOTCH_ADMIN_PASSWORD")
        if not password:
            password = getpass("Password: ")
            if password != getpass("Password again: "):
                raise CommandError("Passwords do not match.")
        try:
            with tenant_context(), transaction.atomic():
                ensure_groups()
                account = Account.objects.filter(university_email__iexact=email).first()
                created = account is None
                if created:
                    ref_id = f"adm-{secrets.token_hex(6)}"
                    while RefUser.objects.filter(id=ref_id).exists():
                        ref_id = f"adm-{secrets.token_hex(6)}"
                    name = {"en": options["name"], "ar": options["name_ar"] or options["name"]}
                    create_reference_user(ref_id, name)
                    account = Account.objects.create_user(
                        university_email=email, password=password, ref_user_id=ref_id, is_staff=True,
                        is_superuser=options["superuser"], display_name_en=name["en"], display_name_ar=name["ar"],
                    )
                    audit(None, "account.create", "account", account.pk)
                else:
                    account.is_staff = True
                    account.is_superuser = account.is_superuser or options["superuser"]
                    account.save(update_fields=["is_staff", "is_superuser"])
                account.groups.add(Group.objects.get(name=options["group"]))
                audit(None, "admin.groups_changed", "account", account.pk)
        except ValidationError as error:
            raise CommandError("Could not create the administrator: " + "; ".join(error.messages)) from None
        verb = "Created" if created else "Granted admin access to"
        self.stdout.write(self.style.SUCCESS(f"{verb} {email} ({options['group']}). Sign in at /login to open /admin."))
