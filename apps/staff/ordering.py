"""D46 lecture numbering: one audited write path for nb_material_order."""

from django.db import IntegrityError, transaction
from django.http import Http404
from rest_framework.exceptions import APIException

from apps.accounts.services import audit

from .models import MaterialOrder
from .services import audit_id, require_course
from .uploads import (
    LectureNumberPending,
    list_materials,
    order_source,
    serialize_material,
)


class LectureNumberTaken(APIException):
    status_code = 409
    default_code = "lecture_number_taken"
    default_detail = "Another lecture of this course has this number."


class NotALecture(APIException):
    status_code = 409
    default_code = "not_a_lecture"
    default_detail = "Only lectures have a lecture number."


@transaction.atomic
def set_lecture_number(account, course_id, material_id, number):
    access = require_course(account, course_id, review=True)
    row = next(
        (
            row
            for row in list_materials(course_id)
            if material_id in (row["id"], row["upload_id"])
        ),
        None,
    )
    if row is None:
        raise Http404
    if row["role"] != "instructor":
        raise NotALecture()
    source_key = order_source(row)
    if source_key is None:
        raise LectureNumberPending()
    orders = MaterialOrder.objects.select_for_update().filter(course_id=course_id)
    if number is None:
        orders.filter(source_key=source_key).delete()
    else:
        if orders.filter(lecture_number=number).exclude(source_key=source_key).exists():
            raise LectureNumberTaken()
        try:
            with transaction.atomic():
                MaterialOrder.objects.update_or_create(
                    course_id=course_id,
                    source_key=source_key,
                    defaults={"lecture_number": number, "updated_by": account},
                )
        except IntegrityError:
            raise LectureNumberTaken() from None
    action = "set" if number is not None else "cleared"
    identity = audit_id(f"course:{course_id}:material:{row['id']}")
    audit(account, f"staff.material_lecture_number_{action}", "material", identity)
    return serialize_material(
        {**row, "lecture_number": number}, include_source=access.can_review
    )
