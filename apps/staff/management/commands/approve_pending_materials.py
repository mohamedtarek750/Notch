from django.core.management.base import BaseCommand

from apps.accounts.services import audit
from apps.core.middleware import tenant_context
from apps.reference.models import RefMaterialVersion
from apps.reference.records import RecordRepository
from apps.staff.services import audit_id


class Command(BaseCommand):
    help = (
        "One-time backfill: approve the pending pages of every current material and publish it, "
        "as new imports now do automatically. Quarantined (unreadable) pages stay out. No AI calls."
    )

    def handle(self, *args, **options):
        pages = materials = 0
        with tenant_context():
            repo = RecordRepository()
            for version in RefMaterialVersion.objects.filter(current_version=True).order_by(
                "course_id", "id"
            ):
                approved = repo.auto_approve_material_version(version.course_id, version.id)
                if approved:
                    materials += 1
                    pages += approved
                    audit(
                        None,
                        "staff.material_auto_approved",
                        "material",
                        audit_id(f"course:{version.course_id}:material:{version.id}"),
                    )
        self.stdout.write(f"Approved {pages} pages in {materials} materials.")
