from django.core.management.base import BaseCommand

from apps.staff.upload_storage import cleanup_uploads


class Command(BaseCommand):
    help = "Delete failed, cancelled, and duplicate uploads, and 24h orphans."

    def handle(self, *args, **options):
        from apps.jobs.models import EngineJob

        count = cleanup_uploads(
            EngineJob.objects.filter(kind="material_import")
            .only("status", "payload", "result")
            .iterator()
        )
        self.stdout.write(f"Removed {count} material upload files.")
