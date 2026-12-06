"""T-12 / D43: answer p_predicted, new event types, tutor style, scope-miss counter."""

import json
from datetime import UTC

import pytest
from django.conf import settings
from django.db import IntegrityError, connection, transaction
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Account, Learner
from apps.core.middleware import tenant_context
from apps.jobs.models import EngineJob
from apps.learning.models import InteractionEvent, MasterySnapshot, ScopeMissCounter
from apps.reference.models import RefCourseAccess, RefMembership, RefUser
from apps.reference.records import RecordRepository

pytestmark = pytest.mark.django_db
ROOT = "/api/v1/courses/L06/"
QUESTION = "Why does the prior matter zq7x?"
WARNING = {"target_objective_id": "obj:1", "prerequisite_objective_id": "c:c0", "warning_level": "significant", "p_mastery": 0.31, "n_evidence": 3, "decision": "shown"}
EXPLANATION = {"objective_id": "obj:1", "style": "analogy", "locale": "ar", "regenerated": False}
TUTOR = {"locale": "en", "question": "q", "strictness": "hints-then-answer", "course_ids": ["L06"], "mastery_context": [], "preferences": {"presentation": "short"}}


@pytest.fixture
def student(settings, request):
    settings.ALLOWED_HOSTS = ["testserver"]
    with tenant_context():
        ref_id = "d43-" + request.node.name[:90]
        RefUser.objects.create(tenant_id=settings.NOTCH_TENANT_ID, id=ref_id, name={})
        RefMembership.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id, role="student", active=True)
        RefCourseAccess.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=ref_id, course_id="L06", access_role="student", active=True)
        repo = RecordRepository()
        if repo.get_course("L06") is None:
            repo.create_course("L06", {"code": "L06", "title": {"ar": "Course", "en": "Course"}})
    account = Account.objects.create_user(university_email="d43@example.test", ref_user_id=ref_id)
    client = APIClient()
    client.force_authenticate(account)
    return client


def seed(student):
    from apps.accounts.services import accept_consent

    accept_consent(student.handler._force_user, "L06", settings.CONSENT_VERSION)
    with tenant_context():
        repo = RecordRepository()
        repo.create_objective("L06", "obj:1", {"objectiveId": "obj:1", "title": {"ar": "O", "en": "O"}, "conceptId": "c1"})
        concepts = [{"id": cid, "label": {"ar": cid, "en": cid}, "evidenceIds": []} for cid in ("c0", "c1")]
        repo.create_graph_release("L06", "release:1", {"graph": {"concepts": concepts, "edges": []}, "publishedAt": "2026-11-30T00:00:00Z"})
        for n in (1, 2):
            repo.create_item("L06", f"item:{n}", {"kind": "choice", "difficulty": "easy", "stem": {"ar": "P", "en": "P"}, "options": [{"id": "a", "label": {"ar": "A", "en": "A"}}, {"id": "b", "label": {"ar": "B", "en": "B"}}], "key": "a", "feedback": {"ar": "F", "en": "F"}, "rubric": {"ar": "R", "en": "R"}, "evidenceIds": ["e1"], "objectiveId": "obj:1", "familyId": f"family:{n}", "approved": True, "hints": [{"ar": "H", "en": "H"}]})
    return Learner.objects.get(account=student.handler._force_user, course_id="L06")


def answer(student, sequence, option="a"):
    item = student.post(ROOT + "practice/next", {}, format="json").data
    data = {"delivery_id": item["delivery_id"], "client_sequence": sequence, "selected_option_id": option}
    response = student.post(ROOT + "attempts", data, format="json")
    assert response.status_code == 200
    return InteractionEvent.objects.get(pk=response.data["event_id"]), data


# --- 7. p_predicted -------------------------------------------------------------------------

def test_p_predicted_is_tracer_probability_before_the_answer(student):
    seed(student)
    first, data = answer(student, 1, "b")
    assert first.payload["p_predicted"] == 0.2
    after_first = MasterySnapshot.objects.get(based_on_event_id=first.pk).mastery
    second, _ = answer(student, 2, "a")
    assert second.payload["p_predicted"] == after_first != 0.2
    assert 0 <= second.payload["p_predicted"] <= 1
    repeat = student.post(ROOT + "attempts", data, format="json")
    assert repeat.data["duplicate"] is True and repeat.data["event_id"] == str(first.pk)


def test_posttest_answer_has_no_p_predicted(student):
    from apps.learning.models import Delivery

    learner = seed(student)
    delivery = Delivery.objects.create(learner=learner, item_id="item:1", item_digest="a" * 64, key_ref="a", choice_ids=["a", "b"], family_id="family:1", objective_id="obj:1", difficulty="easy", context="posttest")
    response = student.post(ROOT + "attempts", {"delivery_id": str(delivery.pk), "client_sequence": 1, "selected_option_id": "a", "context": "posttest"}, format="json")
    assert response.status_code == 200
    assert "p_predicted" not in InteractionEvent.objects.get().payload


# --- event CHECK and export -----------------------------------------------------------------

def make_event(learner, sequence, event_type, payload, objective_id="obj:1"):
    return InteractionEvent.objects.create(learner=learner, course_id="L06", event_type=event_type, occurred_at=timezone.now(), client_sequence=sequence, objective_id=objective_id, payload=payload)


@pytest.mark.parametrize("event_type,payload", [("prerequisite_warning", WARNING), ("explanation_shown", EXPLANATION)])
@pytest.mark.parametrize("extra", ["question", "text", "elapsed_ms", "answer", "email"])
def test_new_event_types_accept_whitelist_and_reject_extra_keys(event_type, payload, extra):
    learner = Learner.objects.create(course_id="L06")
    assert make_event(learner, 1, event_type, payload).pk
    with pytest.raises(IntegrityError), transaction.atomic():
        make_event(learner, 2, event_type, {**payload, extra: "x"})


def test_answer_p_predicted_is_whitelisted_and_extra_answer_keys_are_not():
    from apps.learning.models import Delivery

    learner = Learner.objects.create(course_id="L06")
    base = dict(learner=learner, course_id="L06", event_type="answer_submitted", occurred_at=timezone.now(), objective_id="o", is_correct=True)
    first = Delivery.objects.create(learner=learner, item_id="i", objective_id="o", difficulty="easy", context="practice")
    assert InteractionEvent.objects.create(**base, client_sequence=1, delivery=first, payload={"context": "practice", "p_predicted": 0.2}).pk
    second = Delivery.objects.create(learner=learner, item_id="j", objective_id="o", difficulty="easy", context="practice")
    with pytest.raises(IntegrityError), transaction.atomic():
        InteractionEvent.objects.create(**base, client_sequence=2, delivery=second, payload={"context": "practice", "p_mastery": 0.2})


def test_research_export_keeps_columns_and_includes_new_event_types(student, settings):
    settings.RESEARCH_EXPORT_ENABLED = True
    account = student.handler._force_user
    account.is_staff = True
    account.save(update_fields=["is_staff"])
    learner = seed(student)
    answer(student, 1)
    make_event(learner, 2, "prerequisite_warning", WARNING)
    make_event(learner, 3, "explanation_shown", EXPLANATION)
    response = student.get(ROOT + "research-export")
    assert response.status_code == 200
    rows = [json.loads(line) for line in response.content.decode().splitlines()]
    columns = {"event_id", "schema_version", "event_type", "learner_id", "course_id", "session_id", "client_sequence", "occurred_at", "received_at", "item_id", "objective_id", "is_correct", "payload"}
    assert all(set(row) == columns for row in rows)
    assert {row["event_type"] for row in rows} == {"answer_submitted", "prerequisite_warning", "explanation_shown"}
    assert "p_predicted" in next(row for row in rows if row["event_type"] == "answer_submitted")["payload"]


# --- 6. tutor style and objective -----------------------------------------------------------

@pytest.mark.parametrize("locale", ["ar", "en"])
def test_tutor_style_and_objective_travel_in_the_engine_payload(student, locale):
    """D44(3): style and objective_id are engine payload fields; presentation stays the learner's."""
    seed(student)
    response = student.post(ROOT + "tutor", {"question": QUESTION, "purpose": "official", "locale": locale, "style": "step_by_step", "objective_id": "obj:1"}, format="json")
    assert response.status_code == 202
    job = EngineJob.objects.get(pk=response.data["id"])
    assert (job.payload["style"], job.payload["objective_id"], job.payload["locale"]) == ("step_by_step", "obj:1", locale)
    assert job.payload["preferences"] == {"presentation": "short"}
    assert set(job.payload) == {"question", "locale", "strictness", "course_ids", "mastery_context", "preferences", "style", "objective_id", "purpose", "release_id", "concept_id", "authorization_tenant", "consent_version"}


@pytest.mark.parametrize("style", ["analogy", "real_world", "worked_example", "summary"])
def test_tutor_styles_stay_distinct(student, style):
    seed(student)
    response = student.post(ROOT + "tutor", {"question": QUESTION, "style": style}, format="json")
    assert response.status_code == 202
    job = EngineJob.objects.get(pk=response.data["id"])
    assert (job.payload["style"], job.payload["objective_id"]) == (style, None)


def test_tutor_default_style_keeps_learner_preference(student):
    from apps.accounts.models import Preference

    seed(student)
    Preference.objects.create(account=student.handler._force_user, presentation="example")
    response = student.post(ROOT + "tutor", {"question": QUESTION, "style": "default"}, format="json")
    assert response.status_code == 202
    job = EngineJob.objects.get(pk=response.data["id"])
    assert (job.payload["preferences"], job.payload["style"]) == ({"presentation": "example"}, "default")


def test_tutor_accepts_bank_objective_of_published_concept(student):
    seed(student)
    assert student.post(ROOT + "tutor", {"question": QUESTION, "purpose": "official", "objective_id": "c:c0"}, format="json").status_code == 202


@pytest.mark.parametrize("purpose", ["official", "document"])
def test_tutor_result_is_blocked_after_consent_withdrawal(student, purpose):
    from apps.accounts.services import withdraw_consent

    seed(student)
    request = {"question": QUESTION, "purpose": purpose}
    if purpose == "official":
        request["objective_id"] = "obj:1"
    response = student.post(ROOT + "tutor", request, format="json")
    assert response.status_code == 202
    EngineJob.objects.filter(pk=response.data["id"]).update(status="completed", result={"citations": [], "tokens": 0,
        "answer": {"text": "Stub answer", "locale": "en"}, "refused": None})
    withdraw_consent(student.handler._force_user, "L06", settings.CONSENT_VERSION)
    assert student.get(f"/api/v1/jobs/{response.data['id']}").status_code == 409


@pytest.mark.parametrize("change", ["release", "material"])
def test_official_tutor_result_requires_current_release_and_citation_rights(student, change):
    seed(student)
    citations = ["revoked-page"] if change == "material" else []
    if citations:
        with tenant_context(), connection.cursor() as cursor:
            cursor.execute(
                "INSERT INTO material_versions(tenant_id,id,course_id,source_key,title,role,hash,rights,status)"
                " VALUES ('notch','revoked-version','L06','LECTURE-000000000001','Lecture','instructor','test-hash',%s,'published')",
                [json.dumps({"sendToModel": True, "displayExcerpt": True})],
            )
            cursor.execute(
                "INSERT INTO evidence_chunks(tenant_id,id,version_id,course_id,page,text_content,status)"
                " VALUES ('notch','revoked-page','revoked-version','L06',1,'Synthetic evidence','approved')",
            )
            RecordRepository().create_graph_release("L06", "release:evidence", {
                "graph": {"concepts": [{"id": "c1", "label": {"en": "O", "ar": "O"}, "evidenceIds": citations}], "edges": []},
                "publishedAt": "2026-12-02T00:00:00Z",
            })
    response = student.post(ROOT + "tutor", {"question": QUESTION, "purpose": "official",
                                           "objective_id": "obj:1"}, format="json")
    assert response.status_code == 202
    with tenant_context():
        repo = RecordRepository()
        if change == "release":
            repo.create_graph_release("L06", "release:new", {
                "graph": {"concepts": [{"id": "c1", "label": {"en": "O", "ar": "O"}, "evidenceIds": []}], "edges": []},
                "publishedAt": "2026-12-02T00:00:00Z",
            })
        else:
            with connection.cursor() as cursor:
                cursor.execute("UPDATE material_versions SET rights = jsonb_set(rights, '{sendToModel}', 'false') "
                               "WHERE tenant_id = 'notch' AND id = 'revoked-version'")
    EngineJob.objects.filter(pk=response.data["id"]).update(status="completed", result={"citations": citations,
        "tokens": 1, "answer": {"text": "Stub answer", "locale": "en"}, "refused": None})
    assert student.get(f"/api/v1/jobs/{response.data['id']}").status_code == 409


@pytest.mark.parametrize("body", [{"style": "poetic"}, {"objective_id": "obj:other"}, {"objective_id": "c:missing"}, {"objective_id": "x" * 161}])
def test_tutor_rejects_invalid_style_and_foreign_objective(student, body):
    seed(student)
    response = student.post(ROOT + "tutor", {"question": QUESTION, **body}, format="json")
    assert response.status_code == 400
    assert not EngineJob.objects.exists()


def test_tutor_style_never_touches_mastery_and_question_stays_in_job_payload_only(student):
    seed(student)
    answer(student, 1)
    snapshots = MasterySnapshot.objects.count()
    events = InteractionEvent.objects.count()
    assert student.post(ROOT + "tutor", {"question": QUESTION, "purpose": "official", "style": "analogy", "objective_id": "obj:1"}, format="json").status_code == 202
    assert (MasterySnapshot.objects.count(), InteractionEvent.objects.count()) == (snapshots, events)
    with connection.cursor() as cursor:
        for table in connection.introspection.table_names(cursor):
            if table.startswith("nb_") and table != "nb_engine_job":
                cursor.execute(f'SELECT count(*) FROM "{table}" t WHERE t::text LIKE %s', ["%zq7x%"])
                assert cursor.fetchone()[0] == 0, table


# --- Phase 4: structured explanations ------------------------------------------------------

def test_structured_explanation_travels_only_for_official_objectives(student):
    seed(student)
    response = student.post(ROOT + "tutor", {"question": QUESTION, "purpose": "official", "objective_id": "obj:1", "structured": True, "detail": "brief"}, format="json")
    assert response.status_code == 202
    job = EngineJob.objects.get(pk=response.data["id"])
    assert (job.payload["structured"], job.payload["detail"]) == (True, "brief")
    plain = student.post(ROOT + "tutor", {"question": QUESTION + " again", "purpose": "official", "objective_id": "obj:1", "detail": "detailed"}, format="json")
    assert not {"structured", "detail"} & set(EngineJob.objects.get(pk=plain.data["id"]).payload)


@pytest.mark.parametrize("body", [{"structured": True}, {"structured": True, "purpose": "document"}, {"detail": "huge", "purpose": "official", "objective_id": "obj:1"}])
def test_structured_explanation_rejects_document_mode_and_unknown_detail(student, body):
    seed(student)
    assert student.post(ROOT + "tutor", {"question": QUESTION, **body}, format="json").status_code == 400
    assert not EngineJob.objects.exists()


@pytest.mark.parametrize("structured, section_refs, status", [(True, ["e1"], 409), (False, [], 409), (True, ["foreign"], 409)])
def test_structured_sections_must_cite_the_answers_own_citations(student, structured, section_refs, status):
    """Sections citing evidence outside the checked citations, or on an unstructured job, are refused."""
    seed(student)
    body = {"question": QUESTION, "purpose": "official", "objective_id": "obj:1"}
    if structured:
        body["structured"] = True
    response = student.post(ROOT + "tutor", body, format="json")
    sections = [{"kind": "key_idea", "text": "Idea", "evidence_ids": section_refs or ["x"]}]
    EngineJob.objects.filter(pk=response.data["id"]).update(status="completed", result={"citations": [], "tokens": 1,
        "answer": {"text": "Stub answer", "locale": "en", "sections": sections}, "refused": None})
    assert student.get(f"/api/v1/jobs/{response.data['id']}").status_code == status


def test_structured_explanation_never_touches_mastery(student):
    seed(student)
    answer(student, 1)
    before = (MasterySnapshot.objects.count(), InteractionEvent.objects.count())
    response = student.post(ROOT + "tutor", {"question": QUESTION, "purpose": "official", "objective_id": "obj:1", "structured": True}, format="json")
    EngineJob.objects.filter(pk=response.data["id"]).update(status="completed", result={"citations": [], "tokens": 1,
        "answer": {"text": "Stub answer", "locale": "en"}, "refused": None})
    assert student.get(f"/api/v1/jobs/{response.data['id']}").status_code == 200
    assert (MasterySnapshot.objects.count(), InteractionEvent.objects.count()) == before


# --- D43(4) scope-miss counter trigger ------------------------------------------------------

def tutor_job(key, **extra):
    return EngineJob.objects.create(kind="tutor_answer", course_id="L06", requested_by="u1", payload=TUTOR, idempotency_key=key, **extra)


def complete(job, reason):
    EngineJob.objects.filter(pk=job.pk).update(status="completed", completed_at=timezone.now(), result={"refused": {"reason": reason}, "citations": [], "tokens": 0})


def total():
    return sum(ScopeMissCounter.objects.filter(course_id="L06").values_list("count", flat=True))


def test_refused_completion_counts_once_per_job_and_reason():
    """D44(5): no_evidence and out_of_scope are both counted, each under its own reason."""
    job = tutor_job("k1")
    assert total() == 0
    complete(job, "no_evidence")
    assert total() == 1
    complete(job, "no_evidence")
    EngineJob.objects.filter(pk=job.pk).update(completed_at=timezone.now())
    assert total() == 1
    complete(tutor_job("k2"), "out_of_scope")
    assert total() == 2
    complete(tutor_job("k3"), "injection")
    EngineJob.objects.create(kind="tutor_answer", course_id="L06", requested_by="u1", payload=TUTOR, idempotency_key="k4", status="completed", completed_at=timezone.now(), result={"citations": ["e1"], "refused": None, "tokens": 0})
    assert total() == 2
    tutor_job("k5", status="completed", completed_at=timezone.now(), result={"refused": {"reason": "no_evidence"}, "citations": [], "tokens": 0})
    assert total() == 3
    rows = {row.reason: (row.count, row.objective_id, row.day) for row in ScopeMissCounter.objects.filter(course_id="L06")}
    today = timezone.now().astimezone(UTC).date()
    assert rows == {"no_evidence": (2, None, today), "out_of_scope": (1, None, today)}


def test_scope_counter_records_the_objective_from_the_payload():
    job = EngineJob.objects.create(kind="tutor_answer", course_id="L06", requested_by="u1", payload={**TUTOR, "style": "analogy", "objective_id": "c:c0"}, idempotency_key="k6")
    complete(job, "out_of_scope")
    row = ScopeMissCounter.objects.get(course_id="L06")
    assert (row.objective_id, row.reason, row.count) == ("c:c0", "out_of_scope", 1)


def test_scope_counter_rejects_unknown_reasons():
    from django.db import IntegrityError, transaction

    with pytest.raises(IntegrityError), transaction.atomic():
        ScopeMissCounter.objects.create(course_id="L06", day=timezone.now().date(), reason="injection", count=1)


def test_scope_counter_columns_carry_no_learner_or_text():
    with connection.cursor() as cursor:
        columns = {column.name for column in connection.introspection.get_table_description(cursor, "nb_scope_miss_counter")}
    assert columns == {"id", "course_id", "objective_id", "day", "reason", "count"}
