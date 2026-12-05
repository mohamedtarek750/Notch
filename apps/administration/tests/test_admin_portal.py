"""Admin Portal API: authorization, provisioning into the real tables, relationships, audit, isolation."""

import pytest
from django.contrib.auth.models import Group
from rest_framework.test import APIClient

from apps.accounts.models import Account, AuditEvent, Learner
from apps.accounts.services import provision_account
from apps.administration.models import AcademicProfile, AcademicTerm
from apps.core.middleware import tenant_context
from apps.reference.models import RefAdvisorAssignment, RefCourseAccess, RefMembership, RefUser
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db
PASSWORD = "Correct-Horse-9!"


@pytest.fixture(autouse=True)
def fast_hashing(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


@pytest.fixture
def world():
    with tenant_context():
        repo = RecordRepository()
        repo.create_faculty("F1", {"name": {"ar": "كلية", "en": "Engineering"}})
        repo.create_major("M1", {"name": {"ar": "تخصص", "en": "Computer Engineering"}, "facultyId": "F1"})
        repo.create_course("CML", {"code": "CET351", "title": {"ar": "تعلم الآلة", "en": "Machine Learning"}, "majorId": "M1"})
        repo.create_course("CNN", {"code": "CET352", "title": {"ar": "الشبكات العصبية", "en": "Neural Networks"}, "majorId": "M1"})
        for ref in ("w-student", "w-instructor", "w-advisor"):
            RefUser.objects.create(tenant_id="notch", id=ref, name={"ar": "اسم", "en": ref})
        student = provision_account(email="w-student@example.test", role="student", ref_user_id="w-student",
                                    password=PASSWORD, courses=["CML"])
        instructor = provision_account(email="w-instructor@example.test", role="instructor", ref_user_id="w-instructor",
                                       password=PASSWORD, courses=[])
        advisor = provision_account(email="w-advisor@example.test", role="advisor", ref_user_id="w-advisor",
                                    password=PASSWORD, courses=[])
        RefUser.objects.create(tenant_id="notch", id="adm-1", name={"ar": "مدير", "en": "Admin"})
        RefUser.objects.create(tenant_id="notch", id="adm-2", name={"ar": "مدير", "en": "Academic"})
        RefUser.objects.create(tenant_id="notch", id="staff-legacy", name={"ar": "موظف", "en": "Staff"})
    super_admin = Account.objects.create_user(university_email="root@example.test", password=PASSWORD,
                                              ref_user_id="adm-1", is_staff=True)
    super_admin.groups.add(Group.objects.get(name="Super Admin"))
    academic = Account.objects.create_user(university_email="academic@example.test", password=PASSWORD,
                                           ref_user_id="adm-2", is_staff=True)
    academic.groups.add(Group.objects.get(name="Academic Admin"))
    legacy = Account.objects.create_user(university_email="legacy@example.test", password=PASSWORD,
                                         ref_user_id="staff-legacy", is_staff=True)
    return {"student": student, "instructor": instructor, "advisor": advisor, "admin": super_admin,
            "academic": academic, "legacy": legacy}


def client(world, who):
    api = APIClient()
    if who != "anonymous":
        api.force_login(world[who])
    return api


def in_tenant(fn):
    with tenant_context():
        return fn()


# ---------------------------------------------------------------- authorization


@pytest.mark.parametrize("who", ["student", "instructor", "advisor", "legacy"])
@pytest.mark.parametrize("path", ["/api/v1/admin/dashboard", "/api/v1/admin/students", "/api/v1/admin/activity",
                                  "/api/v1/admin/administrators", "/api/v1/admin/settings"])
def test_academic_roles_and_plain_staff_get_404(world, who, path):
    assert client(world, who).get(path).status_code == 404


def test_anonymous_is_unauthenticated(world):
    assert client(world, "anonymous").get("/api/v1/admin/dashboard").status_code in (401, 403)


def test_admin_without_capability_gets_403(world):
    api = client(world, "academic")
    assert api.get("/api/v1/admin/students").status_code == 200
    response = api.post("/api/v1/admin/students", {"name_en": "X", "email": "x@example.test"}, format="json")
    assert response.status_code == 403 and response.data["error"]["code"] == "forbidden"
    assert api.get("/api/v1/admin/administrators").status_code == 403


def test_admin_login_returns_admin_role_and_capabilities(world):
    api = APIClient()
    response = api.post("/api/v1/auth/login", {"email": "root@example.test", "password": PASSWORD}, format="json")
    assert response.status_code == 200
    assert response.data["role"] == "admin"
    assert "admin.users.create" in response.data["admin"]["capabilities"]
    # Academic accounts keep their role and get no admin block.
    student = APIClient().post("/api/v1/auth/login", {"email": "w-student@example.test", "password": PASSWORD}, format="json")
    assert student.data["role"] == "student" and "admin" not in student.data


def test_plain_staff_without_admin_group_cannot_log_in_to_portal(world):
    response = APIClient().post("/api/v1/auth/login", {"email": "legacy@example.test", "password": PASSWORD}, format="json")
    assert response.status_code == 401


# ---------------------------------------------------------------- provisioning


def test_create_student_writes_identity_membership_access_profile_and_advisor(world):
    api = client(world, "admin")
    response = api.post("/api/v1/admin/students", {
        "name_en": "Mona Adel", "name_ar": "منى عادل", "email": "Mona.Adel@Example.test", "institution_id": "2026-0001",
        "faculty_id": "F1", "major_id": "M1", "academic_year": 2, "course_ids": ["CML"], "advisor_id": "w-advisor",
    }, format="json")
    assert response.status_code == 201, response.data
    ref_id = response.data["id"]
    temporary = response.data["temporary_password"]
    assert temporary and len(temporary) >= 12
    account = Account.objects.get(ref_user_id=ref_id)
    assert account.university_email == "mona.adel@example.test" and account.check_password(temporary)
    with tenant_context():
        assert RefUser.objects.get(id=ref_id).external_id == "2026-0001"
        assert RefMembership.objects.get(user_id=ref_id).role == "student"
        assert RefCourseAccess.objects.get(user_id=ref_id, course_id="CML").access_role == "student"
        assert RefAdvisorAssignment.objects.filter(advisor_id="w-advisor", student_id=ref_id, active=True).exists()
        profile = AcademicProfile.objects.get(account=account)
    assert (profile.faculty_id, profile.major_id, profile.academic_year) == ("F1", "M1", 2)
    assert Learner.objects.filter(account=account, course_id="CML").exists()
    assert AuditEvent.objects.filter(action="account.create", entity_id=str(account.pk), actor=world["admin"]).exists()
    # The new student signs in and lands in the Student Portal with the course.
    login = APIClient().post("/api/v1/auth/login", {"email": "mona.adel@example.test", "password": temporary}, format="json")
    assert login.status_code == 200 and login.data["role"] == "student"
    assert [c["course_id"] for c in login.data["courses"]] == ["CML"]


def test_duplicate_email_and_institution_id_are_refused(world):
    api = client(world, "admin")
    dup = api.post("/api/v1/admin/students", {"name_en": "Dup", "email": "W-STUDENT@example.test"}, format="json")
    assert dup.status_code == 409 and dup.data["error"]["details"] == {"email": ["duplicate"]}
    first = api.post("/api/v1/admin/students", {"name_en": "A", "email": "a@example.test", "institution_id": "ID-1"}, format="json")
    assert first.status_code == 201
    second = api.post("/api/v1/admin/students", {"name_en": "B", "email": "b@example.test", "institution_id": "id-1"}, format="json")
    assert second.status_code == 409 and second.data["error"]["details"] == {"institution_id": ["duplicate"]}
    assert not Account.objects.filter(university_email="b@example.test").exists()


def test_invalid_input_rolls_back_everything(world):
    api = client(world, "admin")
    response = api.post("/api/v1/admin/students", {"name_en": "Ghost", "email": "ghost@example.test", "course_ids": ["NOPE"]},
                        format="json")
    assert response.status_code == 404
    assert not Account.objects.filter(university_email="ghost@example.test").exists()
    weak = api.post("/api/v1/admin/students", {"name_en": "Weak", "email": "weak@example.test", "password": "123"}, format="json")
    assert weak.status_code == 400 and weak.data["error"]["details"] == {"password": ["weak"]}


def test_create_instructor_with_course_permissions_and_advisor_with_students(world):
    api = client(world, "admin")
    response = api.post("/api/v1/admin/instructors", {
        "name_en": "Dr. Hany", "email": "hany@example.test", "password": "Another-Strong-Pass-7",
        "courses": [{"course_id": "CNN", "can_review": True, "can_publish": False}],
    }, format="json")
    assert response.status_code == 201 and response.data["temporary_password"] is None
    ref_id = response.data["id"]
    row = in_tenant(lambda: RefCourseAccess.objects.get(user_id=ref_id, course_id="CNN"))
    assert (row.access_role, row.can_review, row.can_publish) == ("instructor", True, False)
    advisor = api.post("/api/v1/admin/advisors", {"name_en": "Advisor Two", "email": "adv2@example.test",
                                                  "student_ids": ["w-student"]}, format="json")
    assert advisor.status_code == 201
    assert in_tenant(lambda: RefAdvisorAssignment.objects.filter(advisor_id=advisor.data["id"], student_id="w-student").exists())


def test_people_lists_read_the_real_tables(world):
    api = client(world, "admin")
    students = api.get("/api/v1/admin/students").data
    assert [s["id"] for s in students["items"]] == ["w-student"]
    assert students["items"][0]["courses"][0]["code"] == "CET351"
    filtered = api.get("/api/v1/admin/students", {"course_id": "CNN"}).data
    assert filtered["total"] == 0
    assert api.get("/api/v1/admin/instructors").data["total"] == 1


# ---------------------------------------------------------------- relationships


def test_enrollment_shows_in_student_and_instructor_portals_and_is_idempotent(world):
    api = client(world, "admin")
    teach = api.post("/api/v1/admin/teaching", {"instructor_ids": ["w-instructor"], "course_ids": ["CNN"],
                                                "can_review": True, "can_publish": True}, format="json")
    assert teach.status_code == 200 and teach.data["created"] == 1
    enroll = api.post("/api/v1/admin/enrollments", {"student_ids": ["w-student"], "course_ids": ["CNN", "CML"]}, format="json")
    assert enroll.status_code == 200 and (enroll.data["created"], enroll.data["unchanged"]) == (1, 1)
    again = api.post("/api/v1/admin/enrollments", {"student_ids": ["w-student"], "course_ids": ["CNN"]}, format="json")
    assert again.data["unchanged"] == 1 and again.data["created"] == 0
    me = client(world, "student").get("/api/v1/me").data
    assert {c["course_id"] for c in me["courses"]} == {"CML", "CNN"}
    instructor_me = client(world, "instructor").get("/api/v1/me").data
    cnn = next(c for c in instructor_me["courses"] if c["course_id"] == "CNN")
    assert cnn["can_review"] and cnn["can_publish"]
    # A person cannot hold one course in two roles.
    clash = api.post("/api/v1/admin/teaching", {"instructor_ids": ["w-instructor"], "course_ids": ["CML"]}, format="json")
    assert clash.data["created"] == 1
    conflict = api.post("/api/v1/admin/enrollments", {"student_ids": ["w-student"], "course_ids": ["CML"]}, format="json")
    assert conflict.data["unchanged"] == 1
    removed = api.post("/api/v1/admin/enrollments/remove", {"student_ids": ["w-student"], "course_ids": ["CNN"]}, format="json")
    assert removed.data == {"removed": 1}
    # /me still lists the course for consent and privacy (the learner row is history), but access is gone.
    assert client(world, "student").get("/api/v1/courses/CNN/path").status_code == 404
    # History stays: the learner row is retained, the access row is inactive, not deleted.
    assert Learner.objects.filter(account=world["student"], course_id="CNN").exists()
    assert in_tenant(lambda: RefCourseAccess.objects.get(user_id="w-student", course_id="CNN").active) is False


def test_advisor_assignment_grants_and_reassignment_revokes_caseload(world):
    api = client(world, "admin")
    assert client(world, "advisor").get("/api/v1/advisor/students/w-student").status_code == 404
    assert api.post("/api/v1/admin/advising", {"advisor_id": "w-advisor", "student_ids": ["w-student"]}, format="json").status_code == 200
    assert client(world, "advisor").get("/api/v1/advisor/students/w-student").status_code == 200
    with tenant_context():
        RefUser.objects.create(tenant_id="notch", id="w-advisor2", name={"ar": "م", "en": "Advisor 2"})
    provision_account(email="adv-b@example.test", role="advisor", ref_user_id="w-advisor2", password=PASSWORD)
    moved = api.post("/api/v1/admin/advising", {"advisor_id": "w-advisor2", "student_ids": ["w-student"],
                                                "replace_existing": True}, format="json")
    assert moved.data == {"assigned": 1, "replaced": 1}
    assert client(world, "advisor").get("/api/v1/advisor/students/w-student").status_code == 404


def test_deactivation_blocks_login_and_session_and_keeps_history(world):
    api = client(world, "admin")
    student_session = client(world, "student")
    assert student_session.get("/api/v1/me").status_code == 200
    response = api.post("/api/v1/admin/students/w-student/status", {"active": False}, format="json")
    assert response.status_code == 200 and response.data["status"] == "inactive"
    assert student_session.get("/api/v1/me").status_code in (401, 403)
    login = APIClient().post("/api/v1/auth/login", {"email": "w-student@example.test", "password": PASSWORD}, format="json")
    assert login.status_code == 401
    assert Learner.objects.filter(account=world["student"]).exists()
    assert AuditEvent.objects.filter(action="admin.account_deactivated", entity_id=str(world["student"].pk)).exists()
    api.post("/api/v1/admin/students/w-student/status", {"active": True}, format="json")
    login = APIClient().post("/api/v1/auth/login", {"email": "w-student@example.test", "password": PASSWORD}, format="json")
    assert login.status_code == 200


def test_password_reset_returns_one_time_password_and_never_the_hash(world):
    api = client(world, "admin")
    response = api.post("/api/v1/admin/students/w-student/password", {}, format="json")
    assert response.status_code == 200
    temporary = response.data["temporary_password"]
    world["student"].refresh_from_db()
    assert world["student"].check_password(temporary)
    detail = api.get("/api/v1/admin/students/w-student").data
    text = str(detail)
    assert temporary not in text and world["student"].password not in text and "md5$" not in text
    assert detail["activity"][0]["action"] == "admin.password_reset"


# ---------------------------------------------------------------- catalog, terms, curriculum


def test_course_creation_update_and_prerequisite_cycle(world):
    api = client(world, "admin")
    created = api.post("/api/v1/admin/courses", {
        "code": "cet453", "title": {"en": "Cyber Security", "ar": "الأمن السيبراني"}, "major_id": "M1",
        "credit_hours": 3, "level": 4, "semester": "fall", "year": 2026, "instructor_ids": ["w-instructor"], "prerequisites": ["CML"],
    }, format="json")
    assert created.status_code == 201, created.data
    course_id = created.data["id"]
    assert created.data["code"] == "CET453" and created.data["credit_hours"] == 3
    assert (created.data["term"]["semester"], created.data["term"]["year"]) == ("fall", 2026)
    assert [i["id"] for i in created.data["instructors"]] == ["w-instructor"]
    duplicate = api.post("/api/v1/admin/courses", {"code": "CET453", "title": {"en": "Again"}, "semester": "fall", "year": 2026},
                         format="json")
    assert duplicate.status_code == 409
    cycle = api.patch("/api/v1/admin/courses/CML", {"prerequisites": [course_id]}, format="json")
    assert cycle.status_code == 409 and cycle.data["error"]["details"] == {"prerequisites": ["cycle"]}
    # The course is a real catalog record the instructor portal sees.
    instructor_me = client(world, "instructor").get("/api/v1/me").data
    assert course_id in {c["course_id"] for c in instructor_me["courses"]}


def test_faculty_and_major_archive_respect_dependents(world):
    api = client(world, "admin")
    blocked = api.patch("/api/v1/admin/majors/M1", {"status": "archived"}, format="json")
    assert blocked.status_code == 409
    faculty = api.post("/api/v1/admin/faculties", {"name": {"en": "Business", "ar": "الأعمال"}}, format="json").data["id"]
    major = api.post("/api/v1/admin/majors", {"faculty_id": faculty, "name": {"en": "Finance"}}, format="json").data["id"]
    assert api.patch(f"/api/v1/admin/faculties/{faculty}", {"status": "archived"}, format="json").status_code == 409
    assert api.patch(f"/api/v1/admin/majors/{major}", {"status": "archived"}, format="json").status_code == 204
    assert api.patch(f"/api/v1/admin/faculties/{faculty}", {"status": "archived"}, format="json").status_code == 204
    tree = api.get("/api/v1/admin/catalog").data
    assert next(f for f in tree["faculties"] if f["id"] == faculty)["status"] == "archived"


def test_terms_one_current_and_archive_rules(world):
    api = client(world, "admin")
    fall = next(t for t in api.get("/api/v1/admin/terms").data if t["code"] == "fall-2026")  # created by the migration
    spring = api.post("/api/v1/admin/terms", {"semester": "spring", "year": 2027,
                                              "starts_on": "2027-02-01", "ends_on": "2027-06-01"}, format="json").data
    assert (spring["code"], spring["name"], spring["academic_year"]) == ("spring-2027", {"en": "Spring 2027", "ar": "ربيع 2027"}, "2026/2027")
    bad = api.post("/api/v1/admin/terms", {"semester": "summer", "year": 2027, "starts_on": "2027-02-01", "ends_on": "2027-01-01"}, format="json")
    assert bad.status_code == 400
    api.post(f"/api/v1/admin/terms/{fall['id']}/current", format="json")
    api.post(f"/api/v1/admin/terms/{spring['id']}/current", format="json")
    assert in_tenant(lambda: list(AcademicTerm.objects.filter(is_current=True).values_list("code", flat=True))) == ["spring-2027"]
    assert api.patch(f"/api/v1/admin/terms/{spring['id']}", {"status": "archived"}, format="json").status_code == 409
    assert api.patch(f"/api/v1/admin/terms/{fall['id']}", {"status": "archived"}, format="json").status_code == 200


# ---------------------------------------------------------------- permissions, audit, settings, reports


def test_group_changes_prevent_escalation_and_last_super_admin_removal(world):
    academic_api = client(world, "academic")
    assert academic_api.put(f"/api/v1/admin/administrators/{world['legacy'].pk}/groups", {"groups": ["Super Admin"]},
                            format="json").status_code == 403
    api = client(world, "admin")
    assert api.put(f"/api/v1/admin/administrators/{world['admin'].pk}/groups", {"groups": []}, format="json").status_code == 403
    granted = api.put(f"/api/v1/admin/administrators/{world['legacy'].pk}/groups", {"groups": ["Super Admin"]}, format="json")
    assert granted.status_code == 204
    # With two Super Admins one can be removed; the last one cannot.
    legacy_api = client(world, "legacy")
    assert legacy_api.put(f"/api/v1/admin/administrators/{world['admin'].pk}/groups", {"groups": []}, format="json").status_code == 204
    assert api.get("/api/v1/admin/dashboard").status_code == 404  # world["admin"] lost portal access
    world["admin"].groups.add(Group.objects.get(name="Super Admin"))
    world["legacy"].groups.clear()
    world["admin"].groups.clear()
    world["legacy"].groups.add(Group.objects.get(name="Super Admin"))
    world["admin"].groups.add(Group.objects.get(name="User Management Admin"))
    lone = client(world, "admin").post(f"/api/v1/admin/administrators/{world['legacy'].pk}/status", {"active": False}, format="json")
    assert lone.status_code in (403, 404)  # only permissions_manage holders reach it, and never against the last Super Admin
    assert AuditEvent.objects.filter(action="admin.groups_changed").exists()


def test_activity_log_lists_admin_actions_without_payloads(world):
    api = client(world, "admin")
    api.post("/api/v1/admin/advising", {"advisor_id": "w-advisor", "student_ids": ["w-student"]}, format="json")
    log = api.get("/api/v1/admin/activity", {"action": "admin.advisor"}).data
    assert log["total"] >= 1
    entry = log["items"][0]
    assert entry["action"] == "admin.advisor_assigned" and entry["actor"]["email"] == "root@example.test"
    assert set(entry) == {"id", "action", "entity", "entity_id", "occurred_at", "actor"}


def test_settings_change_the_default_for_new_courses(world):
    api = client(world, "admin")
    assert api.put("/api/v1/admin/settings", {"name_en": "SUT", "default_open_enrollment": True}, format="json").status_code == 200
    course = api.post("/api/v1/admin/courses", {"code": "GEN101", "title": {"en": "Intro"}, "semester": "fall", "year": 2026},
                      format="json").data
    assert course["open_enrollment"] is True
    assert api.put("/api/v1/admin/settings", {"database_url": "x"}, format="json").status_code == 400


def test_dashboard_and_reports_count_the_real_rows(world):
    api = client(world, "admin")
    data = api.get("/api/v1/admin/dashboard").data
    assert data["kpis"]["students"] == 1 and data["kpis"]["instructors"] == 1 and data["kpis"]["courses"] == 2
    assert data["kpis"]["enrollments"] == 1 and data["kpis"]["students_without_advisors"] == 1
    assert data["kpis"]["courses_without_instructors"] == 2
    report = api.get("/api/v1/admin/reports").data
    assert report["learning"]["accuracy"] is None  # no answers yet: not available, never 0
    csv = api.get("/api/v1/admin/exports/students")
    assert csv.status_code == 200 and csv["Content-Type"].startswith("text/csv")
    assert b"w-student@example.test" in csv.content


def test_curriculum_assignment_through_admin_portal(world):
    api = client(world, "admin")
    draft = api.post("/api/v1/admin/curricula/drafts", {"curriculum": {
        "majorId": "M1", "label": "2026", "programTitle": "CE",
        "levels": [{"level": 1, "label": "Level 1", "terms": [{"label": "Fall", "courses": [
            {"code": "CET351", "title": "Machine Learning", "prerequisites": [], "courseId": "CML"}]}]}],
        "electiveGroups": [],
    }}, format="json")
    assert draft.status_code == 201, draft.data
    published = api.post(f"/api/v1/admin/curricula/drafts/{draft.data['draft_id']}/publish",
                         {"revision": 1, "acknowledge_warnings": True}, format="json")
    assert published.status_code == 201, published.data
    assigned = api.post("/api/v1/admin/students/w-student/curriculum-assignment", {"major_id": "M1", "version": 1}, format="json")
    assert assigned.status_code == 201
    roadmap = client(world, "student").get("/api/v1/me/roadmap").data
    assert roadmap["state"] != "no_curriculum"
    detail = api.get("/api/v1/admin/students/w-student").data
    assert detail["academic"]["current"]["version"] == 1


def test_rows_of_another_tenant_are_invisible(world, settings):
    api = client(world, "admin")
    assert api.get("/api/v1/admin/students").data["total"] == 1
    # The request binds settings.NOTCH_TENANT_ID; row-level security then hides every "notch" row.
    settings.NOTCH_TENANT_ID = "other-tenant"
    assert api.get("/api/v1/admin/students").data["total"] == 0
    assert api.get("/api/v1/admin/courses").data["total"] == 0
    assert api.get("/api/v1/admin/students/w-student").status_code == 404
