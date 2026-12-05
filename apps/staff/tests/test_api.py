import uuid

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Account, AuditEvent, Learner
from apps.core.middleware import tenant_context
from apps.courses.tests.conftest import create_ref_actor, link_advisor
from apps.reference.models import RefAdvisorAssignment, RefCourseAccess, RefMembership
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db
ROOT = "/api/v1/"
BIL = {"ar": "Title", "en": "Title"}
TEXT = {"title": BIL, "body": BIL}
OVERRIDE = {
    "student_id": "assigned",
    "objective_id": "obj:1",
    "status": "secure",
    "reason": "Instructor evidence",
}
ENDPOINTS = [
    ("get", "courses/C1/settings", None, 200),
    ("put", "courses/C1/settings", {"tutor_strictness": "hints-only"}, 200),
    ("get", "courses/C1/announcements", None, 200),
    ("post", "courses/C1/announcements", TEXT, 201),
    ("post", "courses/C1/interventions", {**TEXT, "objective_id": "obj:1"}, 201),
    ("post", "courses/C1/overrides", OVERRIDE, 201),
    ("delete", "courses/C1/overrides/{override_id}", None, 204),
    ("get", "advisor/caseload", None, 200),
    ("get", "advisor/students/assigned", None, 200),
    (
        "post",
        "advisor/students/assigned/notes",
        {"course_id": "C1", "body": "Advisor note"},
        201,
    ),
]


@pytest.fixture
def actors():
    result = {}
    with tenant_context():
        repo = RecordRepository()
        for course in ("C1", "C2"):
            repo.create_course(course, {"code": course, "title": BIL})
            repo.create_objective(
                course,
                "obj:1",
                {"objectiveId": "obj:1", "title": BIL, "conceptId": "concept:1"},
            )
            repo.create_graph_release(
                course,
                "release:1",
                {
                    "graph": {
                        "concepts": [
                            {"id": "concept:1", "label": BIL, "evidenceIds": []}
                        ],
                        "edges": [],
                    },
                    "publishedAt": "2026-11-30T00:00:00Z",
                },
            )
        for uid, role, course in [
            ("instructor", "instructor", "C1"),
            ("other_instructor", "instructor", "C2"),
            ("advisor", "advisor", None),
            ("assigned", "student", "C1"),
            ("unassigned", "student", "C2"),
            ("reviewer", "instructor", "C1"),
        ]:
            create_ref_actor(
                uid,
                role,
                course_id=course,
                can_review=True,
                can_publish=uid != "reviewer",
            )
            account = Account.objects.create_user(
                f"{uid}@example.test", ref_user_id=uid
            )
            result[uid] = account
        link_advisor("advisor", "assigned")
    return result


def client(account=None, *, csrf=False):
    api = APIClient(enforce_csrf_checks=csrf)
    if account:
        api.force_authenticate(account)
    return api


@pytest.mark.parametrize(
    "role", [None, "instructor", "other_instructor", "advisor", "assigned", "reviewer"]
)
@pytest.mark.parametrize("method,path,data,success", ENDPOINTS)
def test_role_matrix(actors, role, method, path, data, success):
    if "{override_id}" in path:
        response = client(actors["instructor"]).post(
            ROOT + "courses/C1/overrides", OVERRIDE, format="json"
        )
        assert response.status_code == 201
        path = path.format(override_id=response.data["override_id"])
    advisor_route = path.startswith("advisor/")
    allowed = (
        role == "advisor"
        if advisor_route
        else role == "instructor" or (role == "reviewer" and method == "get")
    )
    if method == "get" and path == "courses/C1/announcements" and role == "assigned":
        allowed = True
    expected = 401 if role is None else success if allowed else 404
    response = getattr(client(actors.get(role)), method)(
        ROOT + path, data, format="json"
    )
    assert response.status_code == expected, getattr(response, "data", response.content)


def test_unassigned_student_and_other_course_are_hidden(actors):
    advisor = client(actors["advisor"])
    assert advisor.get(ROOT + "advisor/students/unassigned").status_code == 404
    assert (
        advisor.post(
            ROOT + "advisor/students/unassigned/notes",
            {"course_id": "C2", "body": "No"},
            format="json",
        ).status_code
        == 404
    )
    assert (
        advisor.post(
            ROOT + "advisor/students/assigned/notes",
            {"course_id": "C2", "body": "No"},
            format="json",
        ).status_code
        == 404
    )
    api = client(actors["instructor"])
    assert api.get(ROOT + "courses/C2/settings").status_code == 404
    assert (
        api.post(
            ROOT + "courses/C1/overrides",
            {**OVERRIDE, "student_id": "unassigned"},
            format="json",
        ).status_code
        == 404
    )


def test_settings_announcements_interventions_and_override_persist_and_audit(actors):
    from apps.staff.models import Announcement, CourseSetting, Intervention, Override

    api = client(actors["instructor"])
    assert api.get(ROOT + "courses/C1/settings").data == {
        "tutor_strictness": "hints-then-answer"
    }
    api.put(
        ROOT + "courses/C1/settings", {"tutor_strictness": "hints-only"}, format="json"
    )
    assert CourseSetting.objects.get(course_id="C1").tutor_strictness == "hints-only"
    api.post(ROOT + "courses/C1/announcements", TEXT, format="json")
    api.post(
        ROOT + "courses/C1/interventions",
        {**TEXT, "objective_id": "obj:1"},
        format="json",
    )
    assert Announcement.objects.get().body_en == "Title"
    assert Intervention.objects.get().objective_id == "obj:1"
    response = api.post(ROOT + "courses/C1/overrides", OVERRIDE, format="json")
    override_id = response.data["override_id"]
    assert api.delete(ROOT + f"courses/C1/overrides/{override_id}").status_code == 204
    assert Override.objects.get(pk=override_id).deleted_at is not None
    assert AuditEvent.objects.count() == 5
    assert set(AuditEvent.objects.values_list("entity", flat=True)) == {
        "course_setting",
        "announcement",
        "intervention",
        "override",
    }
    assert set(AuditEvent.objects.values_list("actor_id", flat=True)) == {
        actors["instructor"].pk
    }


@pytest.mark.parametrize(
    "path,data",
    [
        ("settings", {"tutor_strictness": "invalid"}),
        ("announcements", {"title": BIL, "body": {"en": "missing ar"}}),
        ("announcements", {**TEXT, "extra": "no"}),
        ("announcements", {**TEXT, "body": {"ar": "x", "en": "x" * 1501}}),
        ("interventions", TEXT),
        ("overrides", {**OVERRIDE, "reason": "short"}),
        ("overrides", {**OVERRIDE, "status": "other"}),
    ],
)
def test_invalid_mutations_do_not_write_audit(actors, path, data):
    api = client(actors["instructor"])
    method = api.put if path == "settings" else api.post
    assert method(ROOT + "courses/C1/" + path, data, format="json").status_code == 400
    assert not AuditEvent.objects.exists()


def test_unknown_objective_and_cross_course_override_undo(actors):
    api = client(actors["instructor"])
    assert (
        api.post(
            ROOT + "courses/C1/interventions",
            {**TEXT, "objective_id": "missing"},
            format="json",
        ).status_code
        == 404
    )
    assert (
        api.post(
            ROOT + "courses/C1/overrides",
            {**OVERRIDE, "objective_id": "missing"},
            format="json",
        ).status_code
        == 404
    )
    response = api.post(ROOT + "courses/C1/overrides", OVERRIDE, format="json")
    key = response.data["override_id"]
    assert (
        client(actors["other_instructor"])
        .delete(ROOT + f"courses/C2/overrides/{key}")
        .status_code
        == 404
    )
    assert api.delete(ROOT + "courses/C1/overrides/bad-id").status_code == 404


def test_advisor_notes_persist_without_learning_events_or_personal_audit(actors):
    from apps.learning.models import InteractionEvent
    from apps.staff.models import AdvisorNote

    body = {"course_id": "C1", "body": "Private advisor text"}
    assert (
        client(actors["advisor"])
        .post(ROOT + "advisor/students/assigned/notes", body, format="json")
        .status_code
        == 201
    )
    note = AdvisorNote.objects.get()
    assert (
        note.student_id == "assigned"
        and note.course_id == "C1"
        and note.body == body["body"]
    )
    audit = AuditEvent.objects.get()
    assert (
        audit.actor == actors["advisor"]
        and audit.entity == "advisor_note"
        and audit.entity_id == str(note.pk)
    )
    assert "Private" not in str(audit.__dict__)
    assert not InteractionEvent.objects.exists()


@pytest.mark.parametrize("scope", ["assignment", "membership", "course"])
def test_inactive_advisor_scope_is_hidden(actors, scope):
    with tenant_context():
        if scope == "assignment":
            RefAdvisorAssignment.objects.filter(student_id="assigned").update(
                active=False
            )
        elif scope == "membership":
            RefMembership.objects.filter(user_id="assigned").update(active=False)
        else:
            RefCourseAccess.objects.filter(user_id="assigned").update(active=False)
    api = client(actors["advisor"])
    assert (
        api.post(
            ROOT + "advisor/students/assigned/notes",
            {"course_id": "C1", "body": "No"},
            format="json",
        ).status_code
        == 404
    )


def test_caseload_names_and_progress_only_for_assigned_students(actors):
    from apps.learning.models import MasterySnapshot

    for uid, course in [("assigned", "C1"), ("unassigned", "C2")]:
        learner = Learner.objects.create(account=actors[uid], course_id=course)
        MasterySnapshot.objects.create(
            learner=learner,
            course_id=course,
            objective_id="obj:1",
            mastery=0.8,
            model_version="1",
            based_on_event_id=uuid.uuid4(),
            computed_at=timezone.now(),
        )
    api = client(actors["advisor"])
    response = api.get(ROOT + "advisor/caseload")
    assert response.status_code == 200
    assert [row["student_id"] for row in response.data["students"]] == ["assigned"]
    assert "unassigned" not in str(response.data)
    response = api.get(ROOT + "advisor/students/assigned")
    assert response.status_code == 200 and response.data["student_id"] == "assigned"
    assert "learner_id" not in str(response.data) and "university_email" not in str(
        response.data
    )


@pytest.mark.parametrize("method,path,data,success", ENDPOINTS)
def test_authenticated_writes_enforce_csrf(actors, method, path, data, success):
    if method == "get":
        return
    path = path.replace("{override_id}", str(uuid.uuid4()))
    role = "advisor" if path.startswith("advisor") else "instructor"
    assert (
        getattr(client(actors[role], csrf=True), method)(
            ROOT + path, data, format="json"
        ).status_code
        == 403
    )


def add_event(
    account,
    course,
    sequence,
    *,
    correct=None,
    episode=None,
    at=None,
    family=None,
    assisted=False,
):
    from apps.learning.models import Delivery, InteractionEvent

    learner, _ = Learner.objects.get_or_create(account=account, course_id=course)
    delivery = None
    if episode:
        kind, payload = "diagnosis_outcome", {"episode_id": episode, "choice": "stay"}
    else:
        delivery = Delivery.objects.create(
            learner=learner,
            item_id=f"item:{sequence}",
            family_id=family or f"family:{sequence}",
            objective_id="obj:1",
            difficulty="easy",
            context="practice",
            assisted=assisted,
        )
        kind, payload = (
            "answer_submitted",
            {"context": "practice", "answer_format": "choice"},
        )
    return InteractionEvent.objects.create(
        learner=learner,
        course_id=course,
        event_type=kind,
        occurred_at=at or timezone.now(),
        client_sequence=sequence,
        delivery=delivery,
        objective_id="obj:1",
        is_correct=correct,
        assisted_at_submission=assisted if delivery else None,
        payload=payload,
    )


def test_distinct_diagnosis_episodes_drive_caseload_risk(actors):
    for seq, episode in enumerate(["ep:1", "ep:1", "ep:2"], 1):
        add_event(actors["assigned"], "C1", seq, episode=episode)
    api = client(actors["advisor"])
    result = api.get(ROOT + "advisor/caseload")
    assert result.status_code == 200
    assert result.data["students"][0]["risk"] == "watch"
    add_event(actors["assigned"], "C1", 4, episode="ep:3")
    row = api.get(ROOT + "advisor/caseload").data["students"][0]
    assert row["risk"] == "at_risk" and row["reason_code"] == "repeated_diagnosis"


def test_independent_misses_and_advisor_matches_own_mastery(actors):
    from apps.learning.models import MasterySnapshot

    for seq, family, assisted in [
        (1, "f:1", False),
        (2, "f:1", False),
        (3, "f:2", True),
    ]:
        event = add_event(
            actors["assigned"],
            "C1",
            seq,
            correct=False,
            family=family,
            assisted=assisted,
        )
    learner = event.learner
    MasterySnapshot.objects.create(
        learner=learner,
        course_id="C1",
        objective_id="obj:1",
        mastery=0.9,
        model_version="1",
        based_on_event_id=event.pk,
    )
    api = client(actors["advisor"])
    assert api.get(ROOT + "advisor/caseload").data["students"][0]["risk"] == "none"
    event = add_event(actors["assigned"], "C1", 4, correct=False, family="f:3")
    MasterySnapshot.objects.create(
        learner=learner,
        course_id="C1",
        objective_id="obj:1",
        mastery=0.1,
        model_version="1",
        based_on_event_id=event.pk,
    )
    row = api.get(ROOT + "advisor/caseload").data["students"][0]
    assert row["risk"] == "at_risk" and row["reason_code"] == "stuck"
    view = api.get(ROOT + "advisor/students/assigned").data
    own_path = client(actors["assigned"]).get(ROOT + "courses/C1/path")
    assert own_path.status_code == 200
    assert (
        view["courses"][0]["objectives"][0]["p_mastery"]
        == own_path.data["objectives"][0]["mastery"]
    )
    assert (
        view["courses"][0]["objectives"][0]["p_mastery"] != 0.1
    )  # CEO ruling: never project a snapshot independently of status.
    assert view["courses"][0]["objectives"][0]["status"] == "developing"


def test_advisor_view_only_own_notes_and_response_key_privacy(actors):
    from apps.staff.models import AdvisorNote

    AdvisorNote.objects.create(
        author=actors["advisor"], course_id="C1", student_id="assigned", body="Own note"
    )
    AdvisorNote.objects.create(
        author=actors["instructor"],
        course_id="C1",
        student_id="assigned",
        body="Other advisor note",
    )
    view = client(actors["advisor"]).get(ROOT + "advisor/students/assigned")
    assert view.status_code == 200
    assert [note["body"] for note in view.data["notes"]] == ["Own note"]
    forbidden = {
        "learner_id",
        "events",
        "answer",
        "answers",
        "duration",
        "elapsed_ms",
        "university_email",
        "key_ref",
    }

    def keys(value):
        if isinstance(value, dict):
            return set(value) | set().union(*(keys(v) for v in value.values()))
        if isinstance(value, list):
            return set().union(*(keys(v) for v in value))
        return set()

    assert not keys(view.data) & forbidden


def test_caseload_ordering_pagination_and_scoped_cursor(actors):
    from datetime import timedelta

    with tenant_context():
        link_advisor("advisor", "unassigned")
    add_event(
        actors["unassigned"],
        "C2",
        1,
        correct=True,
        at=timezone.now() - timedelta(days=10),
    )
    api = client(actors["advisor"])
    first = api.get(ROOT + "advisor/caseload?limit=1")
    assert first.status_code == 200
    assert first.data["students"][0]["student_id"] == "assigned"
    cursor = first.data["next_cursor"]
    second = api.get(ROOT + "advisor/caseload", {"cursor": cursor, "limit": 1})
    assert second.data["students"][0]["student_id"] == "unassigned"
    assert second.data["next_cursor"] is None
    assert api.get(ROOT + "advisor/caseload?cursor=bad").status_code == 400


def test_advisor_flags_never_grant_instructor_mutations(actors):
    with tenant_context():
        create_ref = RefCourseAccess.objects.create
        from apps.reference.managers import require_tenant_id

        create_ref(
            tenant_id=require_tenant_id(),
            user_id="advisor",
            course_id="C1",
            access_role="advisor",
            can_review=True,
            can_publish=True,
        )
    api = client(actors["advisor"])
    for method, path, data, _ in ENDPOINTS:
        if path.startswith("courses/"):
            path = path.replace("{override_id}", str(uuid.uuid4()))
            expected = (
                200 if method == "get" and path == "courses/C1/announcements" else 404
            )
            assert (
                getattr(api, method)(ROOT + path, data, format="json").status_code
                == expected
            )


def test_mutation_rolls_back_if_audit_fails(actors, monkeypatch):
    from apps.staff import services
    from apps.staff.models import Announcement

    def unavailable(*args, **kwargs):
        raise RuntimeError("Audit unavailable")

    monkeypatch.setattr(services, "audit", unavailable)
    with tenant_context():
        with pytest.raises(RuntimeError, match="Audit unavailable"):
            services.create_content(actors["instructor"], "C1", TEXT)
    assert not Announcement.objects.exists()


def test_announcement_pagination_and_cross_course_cursor(actors):
    api = client(actors["instructor"])
    for index in range(3):
        api.post(
            ROOT + "courses/C1/announcements",
            {"title": BIL, "body": {"ar": str(index), "en": str(index)}},
            format="json",
        )
    first = api.get(ROOT + "courses/C1/announcements?limit=2")
    assert first.status_code == 200 and len(first.data["items"]) == 2
    second = api.get(
        ROOT + "courses/C1/announcements",
        {"cursor": first.data["next_cursor"], "limit": 2},
    )
    assert len(second.data["items"]) == 1 and second.data["next_cursor"] is None
    assert not {row["id"] for row in first.data["items"]} & {
        row["id"] for row in second.data["items"]
    }
    assert (
        client(actors["other_instructor"])
        .get(ROOT + "courses/C2/announcements", {"cursor": first.data["next_cursor"]})
        .status_code
        == 400
    )


def test_delinked_learner_data_does_not_reappear_in_advisor_view(actors):
    from apps.learning.models import MasterySnapshot

    learner = Learner.objects.create(account=None, course_id="C1")
    MasterySnapshot.objects.create(
        learner=learner,
        course_id="C1",
        objective_id="obj:1",
        mastery=0.99,
        model_version="1",
        based_on_event_id=uuid.uuid4(),
    )
    response = client(actors["advisor"]).get(ROOT + "advisor/students/assigned")
    assert response.status_code == 200
    assert response.data["courses"][0]["objectives"][0]["p_mastery"] == 0.2


def test_readiness_only_counts_measurable_published_objectives(actors):
    with tenant_context():
        RecordRepository().create_objective(
            "C1",
            "draft:objective",
            {
                "objectiveId": "draft:objective",
                "title": BIL,
                "conceptId": "draft:concept",
            },
        )
    add_event(actors["assigned"], "C1", 1, correct=True)
    add_event(actors["assigned"], "C1", 2, correct=True)
    row = (
        client(actors["advisor"])
        .get(ROOT + "advisor/students/assigned")
        .data["courses"][0]
    )
    assert row["readiness"] == 1
    assert [objective["objective_id"] for objective in row["objectives"]] == ["obj:1"]
    assert row["objectives"][0]["status"] == "secure"


def test_unpublished_course_has_zero_readiness_and_no_measurable_objectives(actors):
    with tenant_context():
        RecordRepository().create_course("C3", {"code": "C3", "title": BIL})
        from apps.reference.managers import require_tenant_id

        RefCourseAccess.objects.create(
            tenant_id=require_tenant_id(),
            user_id="assigned",
            course_id="C3",
            access_role="student",
        )
    rows = (
        client(actors["advisor"])
        .get(ROOT + "advisor/students/assigned")
        .data["courses"]
    )
    row = next(course for course in rows if course["course_id"] == "C3")
    assert row["readiness"] == 0 and row["objectives"] == []


def test_caseload_risk_rank_precedes_old_activity(actors):
    from datetime import timedelta

    with tenant_context():
        link_advisor("advisor", "unassigned")
    add_event(
        actors["assigned"],
        "C1",
        1,
        correct=True,
        at=timezone.now() - timedelta(days=10),
    )
    add_event(actors["unassigned"], "C2", 1, correct=False)
    add_event(actors["unassigned"], "C2", 2, correct=False)
    rows = client(actors["advisor"]).get(ROOT + "advisor/caseload").data["students"]
    assert [(row["student_id"], row["risk"]) for row in rows] == [
        ("unassigned", "at_risk"),
        ("assigned", "watch"),
    ]


def test_objective_is_matched_by_its_public_id_not_its_record_id(actors):
    """Generated objectives are stored as record `objective:c:<concept>` with public id `c:<concept>`."""
    with tenant_context():
        RecordRepository().create_objective(
            "C1",
            "objective:c:concept-9",
            {"objectiveId": "c:concept-9", "title": BIL, "conceptId": "concept:9"},
        )
    api = client(actors["instructor"])

    def send(objective_id):
        return api.post(
            ROOT + "courses/C1/interventions",
            {**TEXT, "objective_id": objective_id},
            format="json",
        ).status_code

    assert send("c:concept-9") == 201
    assert send("objective:c:concept-9") == 404
