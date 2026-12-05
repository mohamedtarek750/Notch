import pytest

from apps.core.middleware import tenant_context
from apps.reference.managers import require_tenant_id
from apps.reference.models import (
    RefAdvisorAssignment,
    RefCourseAccess,
    RefMembership,
    RefUser,
)


@pytest.fixture
def tenant_ctx():
    with tenant_context():
        yield


def create_ref_actor(
    user_id: str,
    role: str,
    *,
    course_id: str | None = "CET351",
    can_review: bool = False,
    can_publish: bool = False,
) -> dict:
    tenant_id = require_tenant_id()
    RefUser(
        tenant_id=tenant_id,
        id=user_id,
        name={"ar": "اختبار", "en": "Test"},
    ).save(force_insert=True)
    RefMembership(
        tenant_id=tenant_id,
        user_id=user_id,
        role=role,
        active=True,
    ).save(force_insert=True)
    if course_id is not None:
        RefCourseAccess(
            tenant_id=tenant_id,
            user_id=user_id,
            course_id=course_id,
            access_role=role,
            active=True,
            can_review=can_review,
            can_publish=can_publish,
        ).save(force_insert=True)
    return {"user_id": user_id, "role": role, "course_id": course_id}


def link_advisor(advisor_id: str, student_id: str) -> None:
    RefAdvisorAssignment(
        tenant_id=require_tenant_id(),
        advisor_id=advisor_id,
        student_id=student_id,
        active=True,
    ).save(force_insert=True)
