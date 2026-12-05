"""Seed the T-09b browser-test database (never run against shared data).

Run from the repository root with POSTGRES_DB pointing at the task database:
    python manage.py shell -c "exec(open('Notch-Demo/frontend/tests/live/seed_django.py').read())"
Creates one course with a published two-concept graph and one approved item, plus a consented
student, an instructor (review and publish rights) and an advisor. Idempotent.
"""
import os

from django.conf import settings

from apps.accounts.models import Account
from apps.accounts.services import accept_consent, provision_account
from apps.core.middleware import tenant_context
from apps.reference.models import RefAdvisorAssignment, RefCourseAccess, RefMembership, RefUser
from apps.reference.records import RecordRepository

COURSE = "T09B"
PASSWORD = "Live-browser-test-9271"
# A fresh student per run keeps practice repeatable: learning events are append-only.
RUN = os.environ.get("T09B_RUN", "base")
PEOPLE = [("student", f"student.{RUN}@example.test", f"t09b-student-{RUN}"), ("instructor", "instructor.t09b@example.test", "t09b-instructor"), ("advisor", "advisor.t09b@example.test", "t09b-advisor")]


def bi(text):
    return {"ar": text, "en": text}


with tenant_context():
    tenant = settings.NOTCH_TENANT_ID
    repo = RecordRepository()
    if repo.get_course(COURSE) is None:
        repo.create_course(COURSE, {"code": COURSE, "title": {"ar": "مقرر الاختبار", "en": "Browser test course"}, "openEnrollment": True})
    if not repo.list_objectives(COURSE):
        repo.create_objective(COURSE, "obj:1", {"objectiveId": "obj:1", "title": {"ar": "الهدف الأول", "en": "First objective"}, "conceptId": "c1"})
        repo.create_objective(COURSE, "obj:2", {"objectiveId": "obj:2", "title": {"ar": "الهدف الثاني", "en": "Second objective"}, "conceptId": "c2"})
    if not repo._rows("graph_release", COURSE).exists():
        repo.create_graph_release(COURSE, "release:1", {
            "graph": {"concepts": [{"id": "c1", "label": bi("Concept one"), "evidenceIds": []}, {"id": "c2", "label": bi("Concept two"), "evidenceIds": []}],
                      "edges": [{"from": "c1", "to": "c2", "type": "prerequisite", "evidenceIds": [], "origin": "test", "reason": bi("Needed first")}]},
            "publishedAt": "2026-11-30T00:00:00Z",
        })
        repo.create_item(COURSE, "item:1", {
            "kind": "choice", "difficulty": "easy", "stem": {"ar": "اختر الإجابة الصحيحة", "en": "Pick the right answer"},
            "options": [{"id": "a", "label": {"ar": "الخيار أ", "en": "Option A"}}, {"id": "b", "label": {"ar": "الخيار ب", "en": "Option B"}}],
            "key": "a", "feedback": {"ar": "أحسنت", "en": "Well done"}, "rubric": bi("Rubric"), "evidenceIds": ["e1"],
            "objectiveId": "obj:1", "familyId": "family:1", "approved": True, "hints": [{"ar": "تلميح", "en": "A hint"}],
        })
    for role, email, ref_id in PEOPLE:
        if not RefUser.objects.filter(id=ref_id).exists():
            RefUser.objects.create(tenant_id=tenant, id=ref_id, name={"ar": f"{role} ar", "en": f"Test {role}" + (f" {RUN}" if role == "student" else "")})
        if not Account.objects.filter(university_email=email).exists():
            provision_account(email=email, role=role, ref_user_id=ref_id, password=PASSWORD, courses=[COURSE])
    RefAdvisorAssignment.objects.update_or_create(tenant_id=tenant, advisor_id="t09b-advisor", student_id=PEOPLE[0][2], defaults={"active": True})
    RefCourseAccess.objects.filter(user_id="t09b-instructor", course_id=COURSE).update(can_review=True, can_publish=True)
    accept_consent(Account.objects.get(university_email=PEOPLE[0][1]), COURSE, settings.CONSENT_VERSION)
print("seeded", COURSE)
