"""T-12 / D43 learning page API: scenarios on a seeded learner, events and privacy."""

import uuid
from datetime import timedelta

import pytest
from django.conf import settings
from django.db.models import QuerySet
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Account, Learner
from apps.core.middleware import tenant_context
from apps.jobs.models import EngineJob
from apps.learning.models import (
    Delivery,
    InteractionEvent,
    MasterySnapshot,
    TeachingSession,
)
from apps.reference.models import (
    RefCourseAccess,
    RefEvidenceChunk,
    RefMaterialVersion,
    RefMembership,
    RefUser,
)
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db
COURSE = "L12"
ROOT = f"/api/v1/courses/{COURSE}/learning/"
# T <- A <- B <- C (prerequisite chain), D -> T; S part_of T; F is a foundation concept.
CONCEPTS = [("T", ["e2"], None), ("A", ["e1"], None), ("B", ["e1", "e2"], None), ("C", [], None), ("D", [], None), ("S", ["e1"], None), ("F", ["e2"], "foundation")]
EDGES = [("A", "T", "prerequisite"), ("B", "A", "prerequisite"), ("C", "B", "prerequisite"), ("D", "T", "prerequisite"), ("S", "T", "part_of")]
TARGET = "objective:t"  # catalog objective of concept T (D38); the others use c:<concept>
WARNING_KEYS = {"target_objective_id", "prerequisite_objective_id", "warning_level", "p_mastery", "n_evidence", "decision"}
EXPLANATION_KEYS = {"objective_id", "style", "locale", "regenerated"}


def objective(concept):
    return TARGET if concept == "T" else f"c:{concept}"


@pytest.fixture
def student(settings, request):
    settings.ALLOWED_HOSTS = ["testserver"]
    from apps.accounts.services import accept_consent

    ref_id = "page-" + request.node.name[:90]
    with tenant_context():
        tenant = settings.NOTCH_TENANT_ID
        RefUser.objects.create(tenant_id=tenant, id=ref_id, name={})
        RefMembership.objects.create(tenant_id=tenant, user_id=ref_id, role="student", active=True)
        RefCourseAccess.objects.create(tenant_id=tenant, user_id=ref_id, course_id=COURSE, access_role="student", active=True)
        repo = RecordRepository()
        repo.create_course(COURSE, {"code": COURSE, "title": {"ar": "Course", "en": "Course"}})
        repo.create_objective(COURSE, TARGET, {"objectiveId": TARGET, "title": {"ar": "T", "en": "T"}, "conceptId": "T"})
        concepts = [{"id": cid, "label": {"ar": f"{cid}-ar", "en": cid}, "evidenceIds": evidence, **({"scope": scope} if scope else {})} for cid, evidence, scope in CONCEPTS]
        edges = [{"from": src, "to": dst, "type": kind, "reason": {"ar": "r", "en": "r"}} for src, dst, kind in EDGES]
        repo.create_graph_release(COURSE, "release:12", {"graph": {"concepts": concepts, "edges": edges}, "publishedAt": "2026-11-30T00:00:00Z"})
        for cid, *_ in CONCEPTS:
            for n in range(3):
                repo.create_item(COURSE, f"item:{cid}:{n}", {"kind": "choice", "difficulty": "easy", "stem": {"ar": "P", "en": "P"}, "options": [{"id": "a", "label": {"ar": "A", "en": "A"}}, {"id": "b", "label": {"ar": "B", "en": "B"}}], "key": "a", "feedback": {"ar": "F", "en": "F"}, "rubric": {"ar": "R", "en": "R"}, "evidenceIds": ["e1"], "objectiveId": objective(cid), "familyId": f"live:{cid}:{n}", "approved": True})
    account = Account.objects.create_user(university_email="page@example.test", ref_user_id=ref_id)
    accept_consent(account, COURSE, settings.CONSENT_VERSION)
    client = APIClient()
    client.force_authenticate(account)
    return client


def learner_of(client):
    return Learner.objects.get(account=client.handler._force_user, course_id=COURSE)


def history(client, **outcomes):
    """Seed independent answers per concept: '110' = two right then one wrong, each its own family."""
    learner = learner_of(client)
    sequence = InteractionEvent.objects.filter(learner=learner).count() + 1000
    for cid, pattern in outcomes.items():
        for n, outcome in enumerate(pattern):
            family = f"seed:{cid}:{sequence}:{n}"
            delivery = Delivery.objects.create(learner=learner, item_id=family, item_digest="a" * 64, key_ref="a", choice_ids=["a", "b"], family_id=family, objective_id=objective(cid), difficulty="easy", context="practice")
            InteractionEvent.objects.create(learner=learner, course_id=COURSE, event_type="answer_submitted", occurred_at=timezone.now(), client_sequence=sequence, delivery=delivery, item_id=family, objective_id=objective(cid), assisted_at_submission=False, is_correct=outcome == "1", payload={"context": "practice", "unknown": False, "selected_option_id": "a" if outcome == "1" else "b", "answer_format": "choice", "delivery_id": str(delivery.pk), "difficulty": "easy"})
            sequence += 1


def test_teaching_session_resumes_across_days_and_stays_learner_owned(student):
    """A queued informal lesson persists without creating assessment evidence."""
    from apps.accounts.services import accept_consent

    endpoint = ROOT + "teaching"
    started = student.post(endpoint, {"objective_id": TARGET, "locale": "en"}, format="json")
    assert started.status_code == 201
    session_id = started.data["session"]["id"]
    assert started.data["session"]["waiting"] is True
    saved = TeachingSession.objects.get(pk=session_id)
    assert saved.learner == learner_of(student)

    saved.updated_at = timezone.now() - timedelta(days=2)
    saved.save(update_fields=["updated_at"])
    resumed = student.get(endpoint, {"objective_id": TARGET})
    assert resumed.status_code == 200
    assert resumed.data["session"]["id"] == session_id
    assert InteractionEvent.objects.count() == 0
    assert MasterySnapshot.objects.count() == 0

    other_id = f"other-{uuid.uuid4().hex}"
    with tenant_context():
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=other_id, name={})
        RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=other_id,
                                     role="student", active=True)
        RefCourseAccess.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=other_id,
                                       course_id=COURSE, access_role="student", active=True)
    other_account = Account.objects.create_user(university_email=f"{other_id}@example.test", ref_user_id=other_id)
    accept_consent(other_account, COURSE, settings.CONSENT_VERSION)
    other = APIClient()
    other.force_authenticate(other_account)
    own_lookup = other.get(endpoint, {"objective_id": TARGET})
    assert own_lookup.status_code == 200 and own_lookup.data["session"] is None
    assert other.post(f"{endpoint}/{session_id}/actions", {"action": "continue"}, format="json").status_code == 404


def link_term(course_id, ends_on):
    from datetime import date

    from apps.administration.models import AcademicTerm, CourseTerm

    with tenant_context():
        term = AcademicTerm.objects.create(
            tenant_id=settings.NOTCH_TENANT_ID, semester="spring", year=ends_on.year, code=f"spring-{ends_on.year}",
            name_en="Spring", name_ar="الربيع", academic_year=f"{ends_on.year - 1}-{ends_on.year}",
            starts_on=date(ends_on.year, 1, 1), ends_on=ends_on, status="completed")
        CourseTerm.objects.update_or_create(tenant_id=settings.NOTCH_TENANT_ID, course_id=course_id, defaults={"term": term})


def test_teaching_conversations_are_kept_for_the_academic_term_only(student):
    from datetime import date

    from django.core.management import call_command

    from apps.learning.teaching import purge_ended_terms

    endpoint = ROOT + "teaching"

    def start():
        response = student.post(endpoint, {"objective_id": TARGET, "locale": "en"}, format="json")
        assert response.status_code == 201
        return response.data["session"]["id"]

    session_id = start()
    # The term is still running on its last day: the conversation is kept.
    link_term(COURSE, ends_on=date(2099, 6, 30))
    assert purge_ended_terms(today=date(2099, 6, 30)) == 0
    assert student.get(endpoint, {"objective_id": TARGET}).data["session"]["id"] == session_id
    # The day after the term ends, it is deleted.
    assert purge_ended_terms(today=date(2099, 7, 1)) == 1
    assert not TeachingSession.objects.filter(pk=session_id).exists()
    # The command run at server start deletes conversations of an ended term (outside any request).
    start()
    link_term(COURSE, ends_on=date(2000, 6, 30))
    call_command("purge_teaching_sessions")
    assert not TeachingSession.objects.exists()
    # Between server starts, an ended term's conversation is deleted before it can be shown.
    TeachingSession.objects.create(learner=learner_of(student), course_id=COURSE, release_id="release:12",
                                   concept_id="T", objective_id=TARGET)
    assert student.get(endpoint, {"objective_id": TARGET}).data["session"] is None
    assert not TeachingSession.objects.exists()


def answer_live(client, cid, sequence, option="a"):
    item = client.post(f"/api/v1/courses/{COURSE}/practice/next", {"objective_id": objective(cid)}, format="json").data
    assert item["objective_id"] == objective(cid)
    result = client.post(f"/api/v1/courses/{COURSE}/attempts", {"delivery_id": item["delivery_id"], "client_sequence": sequence, "selected_option_id": option}, format="json")
    assert result.status_code == 200


def readiness(client, cid="T"):
    response = client.get(ROOT + "readiness", {"objective_id": objective(cid)})
    assert response.status_code == 200, response.data
    return response.data


def next_activity(client, cid="T"):
    response = client.get(ROOT + "next", {"objective_id": objective(cid)})
    assert response.status_code == 200, response.data
    return response.data


def warn(client, prerequisite, decision, sequence, **extra):
    body = {"target_objective_id": TARGET, "prerequisite_objective_id": objective(prerequisite), "decision": decision, "client_sequence": sequence, **extra}
    return client.post(ROOT + "prerequisite-warnings", body, format="json")


def test_strong_prerequisites_proceed(student):
    history(student, A="111", B="111", D="111")
    data = readiness(student)
    assert (data["recommended_action"], data["reason_code"], data["warning_level"], data["can_proceed"]) == ("proceed", "prerequisites_strong", None, True)
    assert data["remediation_target"] is None and data["reason"]
    assert [(p["concept_id"], p["depth"], p["via"]) for p in data["prerequisites"]] == [("A", 1, None), ("D", 1, None), ("B", 2, "A")]
    assert data["target"]["objective_id"] == TARGET and data["target"]["evidence_band"] == "not_assessed"
    assert all(p["evidence_band"] == "mastered" and p["warning_level"] is None for p in data["prerequisites"])
    step = next_activity(student)
    assert (step["activity"], step["objective_id"], step["reactive"], step["needs_prerequisite_check"], step["remediation_required"]) == ("practice", TARGET, False, False, False)


def test_confirmed_gap_remediates_weakest_prerequisite_within_depth_two(student):
    history(student, A="111", B="000", C="0000", D="111")
    data = readiness(student)
    assert "C" not in {p["concept_id"] for p in data["prerequisites"]}
    assert (data["recommended_action"], data["reason_code"], data["warning_level"]) == ("diagnostic_first", "significant_gap", "significant")
    assert data["remediation_target"]["concept_id"] == "B"
    step = next_activity(student)
    assert (step["activity"], step["concept_id"], step["objective_id"], step["needs_prerequisite_check"]) == ("prerequisite_check", "B", "c:B", True)
    assert step["original_target"]["objective_id"] == TARGET
    assert warn(student, "B", "diagnostic_started", 1).status_code == 201
    assert readiness(student)["recommended_action"] == "diagnostic_first"  # not answered yet
    # Phase 5: only a durable episode outcome confirms a gap; a generic later answer does not.
    answer_live(student, "B", 2, option="b")
    assert readiness(student)["recommended_action"] == "diagnostic_first"
    episode = student.post(ROOT + "diagnosis", {"target_objective_id": TARGET, "prerequisite_objective_id": "c:B"}, format="json").data
    item = student.post(f"{ROOT}diagnosis/{episode['id']}/practice", {}, format="json").data
    assert student.post(f"/api/v1/courses/{COURSE}/attempts", {"delivery_id": item["delivery_id"], "client_sequence": 3, "selected_option_id": "b"}, format="json").status_code == 200
    assert student.post(f"{ROOT}diagnosis/{episode['id']}/evaluate", {}, format="json").data["outcome"] == "confirmed"
    data = readiness(student)
    assert (data["recommended_action"], data["reason_code"], data["remediation_target"]["concept_id"]) == ("remediate", "confirmed_gap", "B")
    step = next_activity(student)
    assert (step["activity"], step["concept_id"], step["remediation_required"], step["can_proceed"]) == ("remediation", "B", True, True)
    assert step["original_target"]["concept_id"] == "T"


def test_insufficient_evidence_is_not_blocked(student):
    history(student, A="1", B="111", D="111")
    data = readiness(student)
    assert (data["recommended_action"], data["reason_code"], data["warning_level"], data["can_proceed"]) == ("collect_evidence", "low_confidence", "low_confidence", True)
    a = next(p for p in data["prerequisites"] if p["concept_id"] == "A")
    assert (a["n_evidence"], a["evidence_band"], a["warning_level"]) == (1, "insufficient_evidence", "low_confidence")
    assert next_activity(student)["activity"] == "practice"


def test_override_is_logged_with_server_values_and_idempotent(student):
    history(student, A="000", B="111", D="111")
    assert warn(student, "A", "overridden", 1, p_mastery=0.99).data["error"]["code"] == "forbidden_field"
    assert not InteractionEvent.objects.filter(event_type="prerequisite_warning").exists()
    first = warn(student, "A", "overridden", 1)
    assert first.status_code == 201 and first.data["warning_level"] == "significant" and first.data["duplicate"] is False
    event = InteractionEvent.objects.get(event_type="prerequisite_warning")
    a = next(p for p in readiness(student)["prerequisites"] if p["concept_id"] == "A")
    assert event.payload == {"target_objective_id": TARGET, "prerequisite_objective_id": "c:A", "warning_level": "significant", "p_mastery": a["p_mastery"], "n_evidence": 3, "decision": "overridden"}
    assert event.objective_id == TARGET and event.session_id
    repeat = warn(student, "A", "overridden", 1)
    assert repeat.status_code == 200 and repeat.data["duplicate"] is True and repeat.data["event_id"] == first.data["event_id"]
    assert warn(student, "A", "shown", 1).data["error"]["code"] == "sequence_conflict"
    assert InteractionEvent.objects.filter(event_type="prerequisite_warning").count() == 1
    assert warn(student, "D", "overridden", 2).status_code == 400  # no warning applies
    assert warn(student, "C", "overridden", 3).status_code == 400  # depth 3


def test_warning_requires_consent(student):
    from apps.accounts.services import withdraw_consent

    withdraw_consent(student.handler._force_user, COURSE, settings.CONSENT_VERSION)
    response = warn(student, "A", "shown", 1)
    assert response.status_code == 409 and response.data["error"]["code"] == "consent_required"


def test_struggle_rechecks_prerequisites(student):
    history(student, T="00", A="110", B="111", D="111")
    step = next_activity(student)
    assert (step["reactive"], step["activity"], step["concept_id"], step["reason_code"]) == (True, "prerequisite_check", "A", "struggle_prerequisite")
    assert step["original_target"]["evidence_band"] == "insufficient_evidence"


def test_struggle_without_prerequisite_gap_offers_explanation(student):
    history(student, T="00", A="111", B="111", D="111")
    step = next_activity(student)
    assert (step["reactive"], step["activity"], step["objective_id"], step["reason_code"]) == (True, "explanation", TARGET, "struggle_no_prerequisite_gap")


def test_gap_resolved_returns_to_target(student):
    history(student, A="111", B="000", D="111")
    warn(student, "B", "diagnostic_started", 1)
    # Phase 5: the two correct answers are bound to a durable episode, whose outcome clears the gap.
    episode = student.post(ROOT + "diagnosis", {"target_objective_id": TARGET, "prerequisite_objective_id": "c:B"}, format="json").data
    for sequence in (2, 3):
        item = student.post(f"{ROOT}diagnosis/{episode['id']}/practice", {}, format="json").data
        assert student.post(f"/api/v1/courses/{COURSE}/attempts", {"delivery_id": item["delivery_id"], "client_sequence": sequence, "selected_option_id": "a"}, format="json").status_code == 200
    assert student.post(f"{ROOT}diagnosis/{episode['id']}/evaluate", {}, format="json").data["outcome"] == "cleared"
    data = readiness(student)
    assert (data["recommended_action"], data["reason_code"], data["warning_level"]) == ("proceed", "gap_resolved", None)
    step = next_activity(student)
    assert (step["activity"], step["objective_id"], step["reason_code"]) == ("practice", TARGET, "gap_resolved")


def test_next_defaults_to_path_and_unknown_objective_is_404(student):
    response = student.get(ROOT + "next")
    assert response.status_code == 200 and response.data["original_target"]["objective_id"] == TARGET
    assert student.get(ROOT + "readiness", {"objective_id": "c:missing"}).status_code == 404
    assert student.get(ROOT + "readiness", {"objective_id": "c:T"}).status_code == 404  # T maps to its catalog objective
    assert student.get(ROOT + "readiness").status_code == 400
    assert student.get(ROOT + "readiness", {"objective_id": TARGET, "p_mastery": "1"}).data["error"]["code"] == "forbidden_field"


def engine_rows(*rows):
    """Play the engine: material rows Django itself may only read."""
    with tenant_context():
        for model, values in rows:
            QuerySet(model).bulk_create([model(tenant_id=settings.NOTCH_TENANT_ID, **values)])


def test_structure_matches_published_graph_once(student):
    engine_rows(
        (RefMaterialVersion, {"id": "mv-10", "course_id": COURSE, "source_key": "LEC-10", "title": "Lecture 10", "role": "instructor", "hash": "h10", "created_at": timezone.now()}),
        (RefMaterialVersion, {"id": "mv-2", "course_id": COURSE, "source_key": "LEC-2", "title": "Lecture 2", "role": "instructor", "hash": "h2", "created_at": timezone.now()}),
        (RefEvidenceChunk, {"id": "e1", "version_id": "mv-10", "course_id": COURSE, "text_content": "x"}),
        (RefEvidenceChunk, {"id": "e2", "version_id": "mv-2", "course_id": COURSE, "text_content": "x"}),
    )
    assert student.get(ROOT + "structure").data["recent_practice_objective_id"] is None
    history(student, A="1", B="000", S="111", F="1")
    response = student.get(ROOT + "structure")
    assert response.status_code == 200
    data = response.data
    assert data["release_id"] == "release:12"
    assert data["recent_practice_objective_id"] == "c:S"  # Later practice on an unassigned concept is excluded.
    assert [(lecture["key"], lecture["title"]) for lecture in data["lectures"]] == [("LEC-2", "Lecture 2"), ("LEC-10", "Lecture 10")]
    assert [[node["concept_id"] for node in lecture["concepts"]] for lecture in data["lectures"]] == [["T"], ["A", "B"]]
    assert [node["concept_id"] for node in data["unassigned"]] == ["C", "D", "F"]
    top = [node for lecture in data["lectures"] for node in lecture["concepts"]] + data["unassigned"]
    ids = [node["concept_id"] for node in top] + [sub["concept_id"] for node in top for sub in node["sub_concepts"]]
    assert sorted(ids) == sorted(cid for cid, *_ in CONCEPTS) and len(ids) == len(set(ids))
    nodes = {node["concept_id"]: node for node in top}
    assert [sub["concept_id"] for sub in nodes["T"]["sub_concepts"]] == ["S"]
    assert nodes["T"]["sub_concepts"][0]["state"] == "completed"
    assert {cid: node["objective_id"] for cid, node in nodes.items()} == {cid: objective(cid) for cid in nodes}
    assert (nodes["A"]["state"], nodes["B"]["state"], nodes["C"]["state"], nodes["T"]["state"]) == ("locked", "available", "available", "available")
    assert nodes["A"]["prerequisite_ids"] == ["B"] and nodes["T"]["prerequisite_ids"] == ["A", "D"]
    assert nodes["F"]["scope"] == "foundation" and nodes["T"]["label"] == {"ar": "T-ar", "en": "T"}


def tutor_job(client, course=COURSE, requested_by=None, result=None, status="completed", locale="ar", purpose="official"):
    payload = {"locale": locale, "question": "q", "strictness": "hints-then-answer", "course_ids": [course], "mastery_context": [], "preferences": {"presentation": "short"}}
    payload.update(purpose=purpose, objective_id=TARGET, release_id="release:12", concept_id="T")
    job = EngineJob.objects.create(kind="tutor_answer", course_id=course, requested_by=requested_by or client.handler._force_user.ref_user_id, payload=payload, idempotency_key=uuid.uuid4().hex)
    EngineJob.objects.filter(pk=job.pk).update(status=status, result={"refused": None} if result is None else result)
    return str(job.pk)


def explain(client, job_id, sequence, **extra):
    body = {"job_id": job_id, "objective_id": TARGET, "style": "analogy", "client_sequence": sequence, **extra}
    return client.post(ROOT + "explanations", body, format="json")


def test_explanation_shown_uses_job_locale_and_is_idempotent(student):
    job = tutor_job(student)
    first = explain(student, job, 1, regenerated=True)
    assert first.status_code == 201 and first.data["duplicate"] is False
    event = InteractionEvent.objects.get(event_type="explanation_shown")
    assert event.payload == {"objective_id": TARGET, "style": "analogy", "locale": "ar", "regenerated": True}
    assert event.objective_id == TARGET
    repeat = explain(student, job, 1, regenerated=True)
    assert repeat.status_code == 200 and repeat.data["duplicate"] is True
    assert explain(student, job, 2, locale="en").data["error"]["code"] == "forbidden_field"


@pytest.mark.parametrize("variant", ["other_user", "refused", "running", "other_course", "missing", "document"])
def test_explanation_needs_own_completed_answer(student, variant):
    job = {
        "other_user": lambda: tutor_job(student, requested_by="someone-else"),
        "refused": lambda: tutor_job(student, result={"refused": {"reason": "no_evidence"}}),
        "running": lambda: tutor_job(student, status="processing"),
        "other_course": lambda: tutor_job(student, course="L99"),
        "missing": lambda: str(uuid.uuid4()),
        "document": lambda: tutor_job(student, purpose="document"),
    }[variant]()
    assert explain(student, job, 1).status_code == 404
    assert not InteractionEvent.objects.filter(event_type="explanation_shown").exists()


def test_learning_page_events_hold_no_text(student):
    history(student, A="000", B="111", D="111")
    warn(student, "A", "shown", 1)
    warn(student, "A", "diagnostic_started", 2)
    explain(student, tutor_job(student), 3)
    events = InteractionEvent.objects.filter(event_type__in=["prerequisite_warning", "explanation_shown"])
    assert events.count() == 3
    enums = {"significant", "minor", "low_confidence", "shown", "diagnostic_started", "overridden", "analogy", "ar", "en", "mixed", TARGET, "c:A"}
    for event in events:
        assert set(event.payload) <= (WARNING_KEYS if event.event_type == "prerequisite_warning" else EXPLANATION_KEYS)
        for value in event.payload.values():
            assert isinstance(value, (bool, int, float)) or value in enums


def test_structure_names_the_enrolled_course_that_teaches_a_foundation_concept(student, settings):
    from apps.accounts.services import accept_consent

    account = student.handler._force_user
    with tenant_context():
        repo = RecordRepository()
        repo.create_course("MATH", {"code": "MATH", "title": {"ar": "رياضيات", "en": "Mathematics"}})
        RefCourseAccess.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=account.ref_user_id, course_id="MATH", access_role="student", active=True)
        sources = {"F": "MATH", "D": "NOT-ENROLLED"}
        concepts = [{"id": cid, "label": {"ar": f"{cid}-ar", "en": cid}, "evidenceIds": evidence,
                     **({"scope": "foundation", "importedFrom": sources[cid]} if cid in sources else {"scope": scope} if scope else {})}
                    for cid, evidence, scope in CONCEPTS]
        edges = [{"from": src, "to": dst, "type": kind, "reason": {"ar": "r", "en": "r"}} for src, dst, kind in EDGES]
        repo.create_graph_release(COURSE, "release:13", {"graph": {"concepts": concepts, "edges": edges}, "publishedAt": "2026-12-01T00:00:00Z"})
    accept_consent(account, "MATH", settings.CONSENT_VERSION)

    data = student.get(ROOT + "structure").data
    assert data["release_id"] == "release:13"
    nodes = {node["concept_id"]: node for node in data["unassigned"]}
    assert nodes["F"]["taught_in"] == {"course_id": "MATH", "title": {"ar": "رياضيات", "en": "Mathematics"}}
    # A teaching course the student is not enrolled in is not linked; course concepts never are.
    assert "taught_in" not in nodes["D"] and "taught_in" not in nodes["C"]
