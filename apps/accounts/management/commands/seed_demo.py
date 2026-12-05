"""Create the three local demo logins. Run import_reference_course CET351 first.

The password comes from NOTCH_DEMO_PASSWORD or a prompt; it is never stored in the repository.
"""

import os
from getpass import getpass

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import Account
from apps.accounts.services import accept_consent, provision_account
from apps.core.middleware import tenant_context
from apps.reference.models import RefAdvisorAssignment, RefCourseAccess, RefUser

COURSE = "CET351"
PEOPLE = ("student", "instructor", "advisor")


class Command(BaseCommand):
    help = "Create student@notch.test, instructor@notch.test and advisor@notch.test for local use."

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError("Demo logins are for local development only (DJANGO_DEBUG is off).")
        password = os.environ.get("NOTCH_DEMO_PASSWORD") or getpass("Password for the demo logins: ")
        tenant = settings.NOTCH_TENANT_ID
        try:
            with tenant_context():
                for role in PEOPLE:
                    ref = f"demo-{role}"
                    RefUser.objects.get_or_create(
                        id=ref, defaults={"tenant_id": tenant, "name": {"ar": f"Demo {role}", "en": f"Demo {role}"}},
                    )
                    email = f"{role}@notch.test"
                    if not Account.objects.filter(university_email=email).exists():
                        provision_account(email=email, role=role, ref_user_id=ref, password=password, courses=[COURSE])
                RefAdvisorAssignment.objects.update_or_create(
                    tenant_id=tenant, advisor_id="demo-advisor", student_id="demo-student", defaults={"active": True},
                )
                RefCourseAccess.objects.filter(user_id="demo-instructor", course_id=COURSE).update(
                    can_review=True, can_publish=True,
                )
                accept_consent(
                    Account.objects.get(university_email="student@notch.test"), COURSE, settings.CONSENT_VERSION,
                )
        except ValidationError as error:
            raise CommandError("Could not create the demo logins: " + "; ".join(error.messages)) from None
        self.stdout.write(self.style.SUCCESS("Demo logins ready: " + ", ".join(f"{r}@notch.test" for r in PEOPLE)))
