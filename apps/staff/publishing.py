"""D36 material publication: upload provenance, evidence, rights and audit."""

from django.db import transaction
from django.db.models import Q
from django.http import Http404
from rest_framework.exceptions import APIException

from apps.accounts.services import audit
from apps.jobs.models import EngineJob
from apps.reference.models import RefMaterialVersion
from apps.reference.records import RecordRepository

from .services import audit_id, require_course
from .uploads import material_versions, serialize_material, with_lecture_numbers


class PublicationConflict(APIException):
    status_code = 409
    default_code = "conflict"
    default_detail = "Material is not ready for publication."


@transaction.atomic
def publish_material(account, material_id):
    material = (
        RefMaterialVersion.objects.select_for_update().filter(id=material_id).first()
    )
    if material is None:
        raise Http404
    course_id = material.course_id
    access = require_course(account, course_id, publish=True)
    jobs = EngineJob.objects.filter(
        kind="material_import", course_id=course_id, status="completed"
    ).filter(
        Q(result__material_version_id=material_id) | Q(result__duplicate_of=material_id)
    )
    confirmed = any(
        job.payload.get("rights_confirmed") is True
        and isinstance(job.payload.get("rights_reference"), str)
        and len(job.payload["rights_reference"].strip()) >= 5
        for job in jobs
    )
    if not confirmed:
        raise PublicationConflict
    if not RecordRepository().publish_material_version(course_id, material_id):
        raise PublicationConflict
    identity = audit_id(f"course:{course_id}:material:{material_id}")
    audit(account, "staff.material_published", "material", identity)
    row = next(row for row in material_versions(course_id) if row["id"] == material_id)
    with_lecture_numbers(course_id, [row])
    return serialize_material(row, include_source=access.can_review)
