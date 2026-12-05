"""Student academic roadmap: assignment, verified completion, enrollment and authorization."""

import pytest
from django.db import DatabaseError, transaction
from rest_framework.test import APIClient

from apps.accounts.models import Account, AuditEvent
from apps.accounts.services import provision_account
from apps.core.middleware import tenant_context
from apps.courses.models import AcademicRecord, CurriculumAssignment
from apps.reference.models import RefUser
from apps.reference.records import RecordRepository

from .test_curriculum import course

pytestmark = pytest.mark.django_db
ADMIN = "/api/v1/admin"
PASSWORD = "Correct-Horse-9!"


def curriculum_body(credit=3):
    return {
        "majorId": "M1",
        "label": "2026",
        "programTitle": "Data Science and Artificial Intelligence Technology Program",
        "levels": [
            {"level": 1, "label": "Level 1", "terms": [
                {"label": "Fall", "courses": [course("CET111", "Introduction to Programming", creditHours=credit, courseId="CA")]},
                {"label": "Spring", "courses": [
                    course("CET112", "Object Oriented Programming", ["CET111"], courseId="CB"),
                    course("HUMUE1", "University Elective I", kind="elective"),
                ]},
            ], "courses": [course("CET191", "CET Internship I", kind="internship")]},
            {"level": 2, "label": "Level 2", "terms": [
                {"label": "Fall", "courses": [course("CET211", "Data Structures", ["CET112"])]},
            ]},
        ],
        "electiveGroups": [{"code": "HUMUE1", "title": "University Elective I", "select": 1, "options": [
            {"code": "HUM141", "title": "Principles of Economics"}, {"code": "HUM131", "title": "Innovation"},
        ]}],
    }


@pytest.fixture
def world():
    with tenant_context():
        repo = RecordRepository()
        repo.create_faculty("F1", {"name": {"ar": "كلية", "en": "Faculty"}})
        repo.create_major("M1", {"name": {"ar": "علوم البيانات", "en": "Data Science"}, "facultyId": "F1"})
        repo.create_course("CA", {"code": "CET111", "title": {"ar": "أ", "en": "A"}, "majorId": "M1"})
        repo.create_course("CB", {"code": "CET112", "title": {"ar": "ب", "en": "B"}, "majorId": "M1"})
        for ref in ("rm-student", "rm-other", "rm-inst"):
            RefUser.objects.create(tenant_id="notch", id=ref, name={"ar": "س", "en": "S"})
    people = {
        "student": provision_account(email="rm-student@example.test", role="student", ref_user_id="rm-student",
                                     password=PASSWORD, courses=["CA"]),
        "other": provision_account(email="rm-other@example.test", role="student", ref_user_id="rm-other",
                                   password=PASSWORD, courses=["CB"]),
        "instructor": provision_account(email="rm-inst@example.test", role="instructor", ref_user_id="rm-inst",
                                        password=PASSWORD, courses=["CA"]),
        "admin": Account.objects.create_user(university_email="rm-admin@example.test", password=PASSWORD,
                                             ref_user_id="admin-rm", is_staff=True),
    }
    return people


def client(world, who):
    api = APIClient()
    api.force_login(world[who])
    return api


def publish(admin, body):
    draft = admin.post(f"{ADMIN}/curricula/drafts", {"curriculum": body}, format="json").data
    response = admin.post(f"{ADMIN}/curricula/drafts/{draft['draft_id']}/publish",
                          {"revision": draft["revision"], "acknowledge_warnings": True}, format="json")
    assert response.status_code == 201, response.data
    return response.data["version"]


def nodes(roadmap):
    out = {}
    for level in roadmap["levels"]:
        for term in level["terms"]:
            out.update({c["code"]: c for c in term["courses"]})
        out.update({c["code"]: c for c in level["courses"]})
    return out


def test_without_an_assignment_there_is_no_roadmap_and_drafts_never_show(world):
    admin = client(world, "admin")
    admin.post(f"{ADMIN}/curricula/drafts", {"curriculum": curriculum_body()}, format="json")
    assert client(world, "student").get("/api/v1/me/roadmap").data == {"state": "no_curriculum"}
    # Only a published version can be assigned; the draft above is not one.
    assert admin.post(f"{ADMIN}/students/rm-student/curriculum", {"major_id": "M1", "version": 1},
                      format="json").status_code == 404


def test_only_admins_assign_and_record_and_only_students_read_a_roadmap(world):
    publish(client(world, "admin"), curriculum_body())
    for who in ("student", "instructor"):
        api = client(world, who)
        assert api.post(f"{ADMIN}/students/rm-student/curriculum", {"major_id": "M1", "version": 1},
                        format="json").status_code == 404
        assert api.post(f"{ADMIN}/students/rm-student/academic-records",
                        {"course_code": "CET111", "term": "Fall 2025", "status": "completed"}, format="json").status_code == 404
    assert client(world, "instructor").get("/api/v1/me/roadmap").status_code == 404
    admin = client(world, "admin")
    assert admin.post(f"{ADMIN}/students/rm-inst/curriculum", {"major_id": "M1", "version": 1},
                      format="json").status_code == 404  # not a student
    assert admin.post(f"{ADMIN}/students/nobody/curriculum", {"major_id": "M1", "version": 1},
                      format="json").status_code == 404


def test_statuses_come_from_enrollment_and_verified_records_only(world):
    admin = client(world, "admin")
    publish(admin, curriculum_body())
    assert admin.post(f"{ADMIN}/students/rm-student/curriculum", {"major_id": "M1", "version": 1},
                      format="json").status_code == 201
    roadmap = client(world, "student").get("/api/v1/me/roadmap").data
    assert roadmap["state"] == "ready"
    assert roadmap["curriculum"] == {
        "major_id": "M1", "major_name": {"ar": "علوم البيانات", "en": "Data Science"},
        "program_title": "Data Science and Artificial Intelligence Technology Program", "version": 1, "label": "2026",
    }
    by_code = nodes(roadmap)
    intro, oop, ds = by_code["CET111"], by_code["CET112"], by_code["CET211"]
    assert (intro["status"], intro["course_id"], intro["knowledge_map"]) == ("enrolled", "CA", True)
    assert intro["dependents"] == ["CET112"] and oop["prerequisites"] == ["CET111"]
    # Linked but not enrolled: academic information only, no internal course id.
    assert (oop["status"], oop["course_id"], oop["knowledge_map"]) == ("not_enrolled", None, False)
    assert ds["status"] == "not_enrolled" and ds["academic_record"] is None
    assert by_code["CET191"]["kind"] == "internship"

    def record(code, status, term):
        response = admin.post(f"{ADMIN}/students/rm-student/academic-records",
                              {"course_code": code, "term": term, "status": status}, format="json")
        assert response.status_code == 201

    record("CET211", "completed", "Fall 2025")
    record("CET112", "failed", "Spring 2025")
    record("HUM141", "completed", "Spring 2025")
    roadmap = client(world, "student").get("/api/v1/me/roadmap").data
    by_code = nodes(roadmap)
    assert by_code["CET211"]["status"] == "completed"  # verified record, not inferred from anything
    assert by_code["CET112"]["status"] == "not_enrolled"
    assert by_code["CET112"]["academic_record"] == {"status": "failed", "term": "Spring 2025"}
    [group] = roadmap["elective_groups"]
    assert group["select"] == 1 and group["chosen"] == ["HUM141"]
    record("CET112", "completed", "Fall 2025")  # a later record replaces the earlier status
    assert nodes(client(world, "student").get("/api/v1/me/roadmap").data)["CET112"]["status"] == "completed"
    # Another student sees none of this.
    assert client(world, "other").get("/api/v1/me/roadmap").data == {"state": "no_curriculum"}
    history = admin.get(f"{ADMIN}/students/rm-student/curriculum").data
    assert history["current"]["version"] == 1 and len(history["academic_records"]) == 4
    assert AuditEvent.objects.filter(actor=world["admin"], action="academic.recorded").count() == 4


def test_a_new_version_reaches_a_student_only_through_a_new_assignment(world):
    admin = client(world, "admin")
    publish(admin, curriculum_body(credit=3))
    admin.post(f"{ADMIN}/students/rm-student/curriculum", {"major_id": "M1", "version": 1}, format="json")
    assert publish(admin, curriculum_body(credit=4)) == 2
    student = client(world, "student")
    assert nodes(student.get("/api/v1/me/roadmap").data)["CET111"]["credit_hours"] == 3
    admin.post(f"{ADMIN}/students/rm-student/curriculum", {"major_id": "M1", "version": 2}, format="json")
    roadmap = student.get("/api/v1/me/roadmap").data
    assert roadmap["curriculum"]["version"] == 2 and nodes(roadmap)["CET111"]["credit_hours"] == 4
    assert [a["version"] for a in admin.get(f"{ADMIN}/students/rm-student/curriculum").data["assignments"]] == [1, 2]


def test_academic_rows_are_append_only(world):
    admin = client(world, "admin")
    publish(admin, curriculum_body())
    admin.post(f"{ADMIN}/students/rm-student/curriculum", {"major_id": "M1", "version": 1}, format="json")
    with tenant_context():
        with pytest.raises(TypeError):
            CurriculumAssignment.objects.all().update(version=2)
        with pytest.raises(TypeError):
            AcademicRecord.objects.all().delete()
        with pytest.raises(DatabaseError), transaction.atomic():
            CurriculumAssignment.objects.all()._raw_delete(CurriculumAssignment.objects.db)
        assert CurriculumAssignment.objects.count() == 1


def test_demo_roadmap_seed_publishes_the_official_curriculum_once_and_assigns_it(settings, monkeypatch):
    from io import StringIO

    from django.core.management import call_command

    settings.DEBUG = True
    monkeypatch.setenv("NOTCH_DEMO_PASSWORD", PASSWORD)
    call_command("import_reference_course", "CET351", stdout=StringIO())
    call_command("seed_demo", stdout=StringIO())
    call_command("seed_demo_roadmap", "--sample-records", stdout=StringIO())
    call_command("seed_demo_roadmap", "--sample-records", stdout=StringIO())  # idempotent
    student = APIClient()
    student.force_login(Account.objects.get(university_email="student@notch.test"))
    roadmap = student.get("/api/v1/me/roadmap").data
    assert roadmap["state"] == "ready" and roadmap["curriculum"]["version"] == 1
    assert roadmap["curriculum"]["program_title"] == "Data Science and Artificial Intelligence Technology Program"
    by_code = nodes(roadmap)
    assert len(by_code) == 45  # 43 semester courses and 2 internships
    assert (by_code["CET351"]["status"], by_code["CET351"]["course_id"]) == ("enrolled", "CET351")
    assert by_code["CET111"]["status"] == "completed" and "(sample)" in by_code["CET111"]["academic_record"]["term"]
    assert by_code["CET341"]["status"] == "not_enrolled"
    with tenant_context():
        assert RecordRepository().list_curriculum_releases("sut-dsai").__len__() == 1
        assert CurriculumAssignment.objects.count() == 1
