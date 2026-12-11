"""Graph approval, publication and question-bank integration on the isolated test database."""

import json
import uuid
from types import SimpleNamespace
from unittest.mock import Mock

import psycopg
import pytest
from django.db import DatabaseError, connection, transaction

from apps.accounts.models import Account, AuditEvent
from apps.core.middleware import tenant_context
from apps.courses.tests.conftest import create_ref_actor
from apps.jobs.models import EngineJob
from apps.knowledge import auto, services
from apps.knowledge.ids import edge_id
from apps.knowledge.models import ConceptEvaluation
from apps.learning.tests.test_api import seed_learning, student  # noqa: F401
from apps.reference.build_jobs import BuildJobRepository
from apps.reference.models import RefRecord
from apps.reference.records import RecordRepository
from apps.staff.tests.test_api import client

pytestmark = pytest.mark.django_db
COURSE = "L06"
BIL = {"ar": "ع", "en": "Concept"}
REASON = {"ar": "سبب", "en": "Reason"}


def sql(statement, params=()):
    with tenant_context(), connection.cursor() as cursor:
        cursor.execute(statement, params)


@pytest.fixture
def course(student):  # noqa: F811
    seed_learning(student)
    sql("INSERT INTO material_versions (tenant_id, id, course_id, source_key, title, role, hash, rights, status) "
        "VALUES ('notch', 'mv-auto', %s, 'LECTURE-AUTOAUTOAUTO', 'Lecture', 'instructor', 'h-auto', %s, 'published')",
        [COURSE, json.dumps({"sendToModel": True, "displayExcerpt": True})])
    for chunk, page in (("ev-a", 1), ("ev-b", 2), ("e1", 3)):
        sql("INSERT INTO evidence_chunks (tenant_id, id, version_id, course_id, page, text_content, status) "
            "VALUES ('notch', %s, 'mv-auto', %s, %s, 'Evidence text long enough.', 'approved')", [chunk, COURSE, page])
    with tenant_context():
        create_ref_actor("auto-instructor", "instructor", course_id=COURSE, can_review=True, can_publish=True)
    instructor = Account.objects.create_user("auto-instructor@example.test", ref_user_id="auto-instructor")
    return student, client(instructor)


def concept(cid, evidence):
    return {"id": cid, "label": BIL, "evidenceIds": evidence}


def edge(src, dst, evidence=("ev-a",)):
    return {"from": src, "to": dst, "type": "prerequisite", "reason": REASON, "evidenceIds": list(evidence)}


def extraction(record_id, concepts, edges, *, scope=None, evidence=None, owner="auto-instructor"):
    extracted = {"concepts": concepts, "edges": edges}
    data = {"kind": "prerequisite-extraction", "status": "pending", "graph": extracted, "extracted": extracted,
            "evidenceIds": ["ev-a", "ev-b"] if evidence is None else evidence,
            "lectureConceptIds": [c["id"] for c in concepts]}
    if scope is not None:
        data["scope"] = {"lectureSourceKey": scope}
    sql("INSERT INTO records (tenant_id, id, kind, course_id, owner_id, data) VALUES ('notch', %s, 'knowledge_proposal', %s, %s, %s::jsonb)",
        [record_id, COURSE, owner, json.dumps(data)])


def scored(record_id, scores, *, errors=None):
    results = {cid: {"score": score} for cid, score in scores.items()}
    results.update({cid: {"error": reason} for cid, reason in (errors or {}).items()})
    with tenant_context():
        updated = ConceptEvaluation.objects.filter(course_id=COURSE, proposal_id=record_id).update(
            results=results, status="failed" if errors else "completed",
        )
    assert updated == 1


def proposal(record_id):
    with tenant_context():
        return RefRecord.objects.get(kind="knowledge_proposal", course_id=COURSE, id=record_id).data


def releases():
    with tenant_context():
        return RefRecord.objects.filter(kind="graph_release", course_id=COURSE).count()


def test_question_bank_run_requires_confirmation_and_recovers_after_quota(course):
    learner, instructor = course
    root = f"/api/v1/courses/{COURSE}/question-bank"
    with tenant_context():
        RecordRepository().create_graph_release(COURSE, "bank-release", {
            "graph": {"concepts": [concept(cid, ["ev-a"]) for cid in "ABCD"] + [concept("E", [])], "edges": []},
            "publishedAt": "2026-12-01T00:00:00Z",
        })
    options = instructor.get(f"{root}/options").data
    assert {entry["id"] for entry in options["concepts"] if entry["available"]} == {"c:A", "c:B", "c:C", "c:D"}
    assert options["lectures"][0]["id"] == "mv-auto"
    assert learner.get(f"{root}/options").status_code == 404
    assert learner.get(f"{root}/run").status_code == 404
    assert instructor.post(f"{root}/drafts", {}, format="json").status_code == 400
    assert instructor.post(f"{root}/drafts", {"objective_ids": ["c:A"]}, format="json").status_code == 400
    url = f"{root}/run"
    body = {
        "id": str(uuid.uuid4()), "objective_ids": [f"c:{cid}" for cid in "ABCD"],
        "kinds": {"choice": 0, "critique": 0, "transfer": 1},
        "difficulty": {"easy": 0, "medium": 0, "hard": 1},
        "per_concept": 2, "confirmed_calls": 4,
    }
    assert instructor.post(url, {**body, "confirmed_calls": 3}, format="json").status_code == 400
    assert instructor.post(url, {**body, "objective_ids": ["c:A", "c:B", "c:C", "c:E"]}, format="json").status_code == 409
    assert not EngineJob.objects.filter(course_id=COURSE, kind="question_draft").exists()
    response = instructor.post(url, body, format="json")
    assert response.status_code == 202
    assert instructor.post(url, body, format="json").status_code == 202
    assert instructor.post(url, {**body, "id": str(uuid.uuid4())}, format="json").status_code == 409
    jobs = EngineJob.objects.filter(course_id=COURSE, kind="question_draft")
    assert jobs.count() == 4
    second = jobs.get(payload__run__position=1)
    assert second.payload["plan"] == [{"objective_id": "B", "kind": "transfer", "difficulty": "hard"}] * 2
    jobs.filter(pk=second.pk).update(status="failed", error_code="provider_quota")
    success = draft("run-a-good", conceptId="A", objectiveId="c:A", kind="transfer", difficulty="hard")
    jobs.filter(payload__run__position=0).update(status="completed", result={
        "items": [{**success, "objective_id": "A", "kind": "transfer", "difficulty": "hard"}],
        "dropped": [{"objective_id": "A", "reason": "missing_item"}], "tokens": 80,
    })
    paused = instructor.get(url).data
    assert paused["paused"] == 2 and not paused["running"]
    assert [row["status"] for row in paused["concepts"]] == ["partial", "failed", "paused", "paused"]
    assert paused["concepts"][0]["reasons"] == ["missing_item"]
    assert paused["concepts"][0]["published"] == 1
    assert paused["concepts"][1]["reasons"] == ["provider_quota"]
    action = {"id": body["id"], "request_id": str(uuid.uuid4()), "action": "retry", "confirmed_calls": 2}
    assert instructor.patch(url, {**action, "confirmed_calls": 1}, format="json").status_code == 409
    assert instructor.patch(url, action, format="json").status_code == 202
    assert instructor.patch(url, action, format="json").status_code == 202
    assert jobs.count() == 6
    retries = jobs.filter(idempotency_key__startswith=f"bank:{action['request_id']}:")
    assert dict(retries.values_list("payload__run__position", "payload__settings__perConcept")) == {0: 1, 1: 2}
    retries.update(status="cancelled")
    resumed = instructor.patch(url, {**action, "request_id": str(uuid.uuid4()), "action": "resume"}, format="json")
    assert resumed.status_code == 202
    assert resumed.data["paused"] == 0 and resumed.data["running"]
    assert resumed.data["concepts"][0]["published"] == 1
    assert jobs.count() == 6


def test_question_bank_retry_keeps_the_reference_plan_after_settings_round_trip(course):
    """Hosted regression: a concept whose first job failed (provider 503) was retried with a plan
    built from jsonb-ordered settings ({"easy","hard","medium"}), the engine planned in schema order
    and refused every retry as stale_source, so the concept never received questions."""
    _, instructor = course
    root = f"/api/v1/courses/{COURSE}/question-bank"
    with tenant_context():
        RecordRepository().create_graph_release(COURSE, "plan-release", {
            "graph": {"concepts": [concept(cid, ["ev-a"]) for cid in "AB"], "edges": []},
            "publishedAt": "2026-12-01T00:00:00Z",
        })
    url = f"{root}/run"
    body = {
        "id": str(uuid.uuid4()), "objective_ids": ["c:A", "c:B"],
        "kinds": {"choice": 3, "critique": 1, "transfer": 0},
        "difficulty": {"easy": 1, "medium": 2, "hard": 1},
        "per_concept": 3, "confirmed_calls": 2,
    }
    assert instructor.post(url, body, format="json").status_code == 202
    jobs = EngineJob.objects.filter(course_id=COURSE, kind="question_draft")
    expected = ["choice/easy", "choice/medium", "critique/hard"]  # reference planItems, offset 0

    def plan(job):
        return [f"{row['kind']}/{row['difficulty']}" for row in job.payload["plan"]]

    first = jobs.get(payload__run__position=0)
    assert plan(first) == expected
    # The stored settings come back from jsonb in a different key order.
    assert list(EngineJob.objects.get(pk=first.pk).payload["settings"]["difficulty"]) != ["easy", "medium", "hard"]
    jobs.filter(payload__run__position=0).update(status="failed", error_code="provider_unavailable")
    jobs.filter(payload__run__position=1).update(status="completed", result={
        "items": [{**draft("plan-b", conceptId="B", objectiveId="c:B", kind="choice", difficulty="easy"),
                   "objective_id": "B", "kind": "choice", "difficulty": "easy"}],
        "dropped": [], "tokens": 80,
    })
    current = instructor.get(url).data
    assert [row["status"] for row in current["concepts"]] == ["failed", "partial"]
    action = {"id": body["id"], "request_id": str(uuid.uuid4()), "action": "retry", "confirmed_calls": 2}
    assert instructor.patch(url, action, format="json").status_code == 202
    retries = jobs.filter(idempotency_key__startswith=f"bank:{action['request_id']}:")
    assert plan(retries.get(payload__run__position=0)) == expected
    # B has one published item, so its retry asks for the 2 missing slots, rotated by that item.
    with tenant_context():
        published = [item for item in RecordRepository().list_items(COURSE) if item.data.conceptId == "B"]
    assert len(published) == 1
    partial = retries.get(payload__run__position=1)
    assert partial.payload["settings"]["perConcept"] == 2
    assert plan(partial) == ["choice/medium", "choice/easy"]  # reference planItems, offset 1


def test_build_history_shows_the_request_and_discoveries_from_each_completed_document(course, monkeypatch):
    _, instructor = course
    url = f"/api/v1/courses/{COURSE}/knowledge/builds"
    requested = instructor.post(url, {"document_ids": ["mv-auto"]}, format="json")
    assert requested.status_code == 202
    waiting = instructor.get(url)
    assert waiting.data["request"]["id"] == requested.data["id"]
    assert waiting.data["request"]["status"] == "queued"
    assert waiting.data["items"] == []

    docs = [
        {"versionId": "mv-auto", "sourceKey": "lecture-a", "title": "Lecture A", "role": "instructor"},
        {"versionId": "mv-b", "sourceKey": "lecture-b", "title": "Lecture B", "role": "instructor"},
        {"versionId": "ref", "sourceKey": "reference", "title": "Reference", "role": "umbrella"},
    ]
    with tenant_context():
        build = BuildJobRepository().enqueue(COURSE, "auto-instructor", "en", "progress-test", docs)
    queued = instructor.get(url)
    assert [d["completedSteps"] for d in queued.data["items"][0]["documents"]] == [0, 0, 0]
    extraction("p-a", [concept("A", ["ev-a"]), concept("B", ["ev-b"])], [edge("A", "B")])
    extraction("p-b", [concept("A", ["ev-a"]), concept("B", ["ev-b"]), concept("C", ["ev-a"])],
               [edge("A", "B"), edge("B", "C")])
    EngineJob.objects.filter(pk=requested.data["id"]).update(
        status="completed", result={"build_job_id": build.id, "reused": False},
    )
    docs[0].update(status="completed", completedSteps=3, proposalId="p-a")
    docs[1].update(status="processing", completedSteps=2)
    docs[2].update(status="completed", completedSteps=1)
    # The engine owns these status transitions. Supply its later snapshots without writing its table.
    snapshot = SimpleNamespace(id=build.id, status="processing", locale="en", created_at=build.created_at,
                               updated_at=build.created_at, documents=docs)
    build_rows = Mock()
    build_rows.filter.return_value.order_by.return_value = [snapshot]
    monkeypatch.setattr(services, "RefBuildJob", SimpleNamespace(objects=build_rows))
    progress = instructor.get(url)
    assert progress.data["request"]["result"] == {"build_job_id": build.id, "reused": False}
    [row] = progress.data["items"]
    assert [(d["status"], d["completedSteps"]) for d in row["documents"]] == [
        ("completed", 3), ("processing", 2), ("completed", 1),
    ]
    assert (row["concepts_found"], row["links_found"], row["no_links_reason"]) == (2, 1, None)

    docs[1].update(status="completed", completedSteps=4, proposalId="p-b")
    snapshot.status = "completed"
    [row] = instructor.get(url).data["items"]
    assert (row["concepts_found"], row["links_found"], row["no_links_reason"]) == (3, 2, None)


def test_empty_link_reason_comes_from_completed_proposal_evidence():
    docs = [{"role": "instructor", "status": "completed", "proposalId": "p"}]
    graph = {"concepts": [concept("A", ["ev-a"])], "edges": []}
    no_matches = {"p": {"extracted": graph, "stats": {"lectureConcepts": 1, "conceptsWithoutUmbrellaPassage": 1}}}
    assert services.build_discoveries("completed", docs, no_matches)["no_links_reason"] == "no_matching_reference"
    partial = {"p": {"extracted": graph, "stats": {"partial": True}}}
    assert services.build_discoveries("completed", docs, partial)["no_links_reason"] == "partial_link_extraction"
    assert services.build_discoveries("completed", docs, {"p": {"extracted": graph}})["no_links_reason"] == "no_supported_links"
    assert services.build_discoveries("completed", docs, {})["links_found"] is None


def test_lecture_detail_uses_only_concepts_citing_the_selected_lecture_version(course):
    learner, instructor = course
    key = "LECTURE-AUTOAUTOAUTO"
    source_concept = {**concept("same-lecture", ["ev-b", "reference", "ev-a", "ev-b"]), "summary": BIL}
    extraction("p-lecture", [source_concept, concept("reference-only", ["reference"])], [], scope=key)
    extraction("p-older-version", [concept("older-version", ["ev-old"])], [], scope=key, evidence=["ev-old"])
    extraction("p-other-lecture", [concept("other-lecture", ["ev-a"])], [], scope="LECTURE-OTHER")

    url = f"/api/v1/courses/{COURSE}/materials/mv-auto"
    assert learner.get(url).status_code == 404
    response = instructor.get(url)
    assert response.status_code == 200
    assert response.data["material"]["id"] == "mv-auto"
    assert response.data["extraction_complete"] is True
    assert response.data["concepts"] == [
        {"id": "same-lecture", "label": BIL, "summary": BIL, "pages": [1, 2], "proposal_id": "p-lecture",
         "status": "scoring", "confidence": None, "scoring_error": None},
    ]


def test_lecture_detail_shows_published_concepts_when_a_course_instructor_cannot_review(course):
    from apps.knowledge.publication import run_publication_pass

    learner, instructor = course
    extraction("p-release", [concept("published", ["ev-a"])], [], scope="LECTURE-AUTOAUTOAUTO")
    scored("p-release", {"published": 95})
    run_publication_pass(kind="graph")
    assert learner.get(f"/api/v1/courses/{COURSE}/graph").status_code == 200
    with tenant_context():
        create_ref_actor("lecture-viewer", "instructor", course_id=COURSE, can_review=False, can_publish=False)
    viewer = Account.objects.create_user("lecture-viewer@example.test", ref_user_id="lecture-viewer")

    url = f"/api/v1/courses/{COURSE}/materials/mv-auto"
    response = client(viewer).get(url)
    assert response.status_code == 200
    assert "source" not in response.data["material"]
    assert response.data["concepts"] == [
        {"id": "published", "label": BIL, "summary": None, "pages": [1], "status": "published",
         "confidence": None, "scoring_error": None},
    ]
    assert instructor.get(f"{url}-missing").status_code == 404


def test_background_publishes_after_scoring_and_student_reads_do_not_publish(course):
    from apps.knowledge.publication import run_publication_pass

    learner, _ = course
    extraction("p-ok", [concept("A", ["ev-a"]), concept("B", ["ev-b"])], [edge("A", "B")])
    before = releases()
    assert [c["id"] for c in learner.get(f"/api/v1/courses/{COURSE}/graph").data["concepts"]] == ["c1"]
    assert releases() == before
    scored("p-ok", {"A": 80, "B": 100})
    assert [c["id"] for c in learner.get(f"/api/v1/courses/{COURSE}/graph").data["concepts"]] == ["c1"]
    assert releases() == before
    run_publication_pass()
    response = learner.get(f"/api/v1/courses/{COURSE}/graph")
    assert response.status_code == 200, response.data
    assert {c["id"] for c in response.data["concepts"]} == {"A", "B"}
    assert [(e["from"], e["to"], e["type"]) for e in response.data["edges"]] == [("A", "B", "prerequisite")]
    stored = proposal("p-ok")
    assert stored["status"] == "published"
    assert [e["proposalEdgeId"] for e in stored["graph"]["edges"]] == [edge_id("A", "B")]
    assert releases() == before + 1
    # Idempotent: further reads, by anyone, publish nothing new.
    assert learner.get(f"/api/v1/courses/{COURSE}/graph").status_code == 200
    assert learner.get(f"/api/v1/courses/{COURSE}/path").status_code == 200
    assert releases() == before + 1
    actions = set(AuditEvent.objects.filter(actor=None).values_list("action", flat=True))
    assert "knowledge.graph_auto_published" in actions


@pytest.mark.parametrize("edges,concepts,reason", [
    ([edge("A", "B"), edge("B", "A")], [concept("A", ["ev-a"]), concept("B", ["ev-b"])], "cycle"),
    ([edge("A", "B")], [concept("A", ["ev-a"]), concept("B", [])], "needs evidence"),
])
def test_graph_that_fails_a_check_is_not_published_and_the_instructor_sees_why(course, edges, concepts, reason):
    learner, instructor = course
    extraction("p-bad", concepts, edges)
    scored("p-bad", {"A": 90, "B": 90})
    before = releases()
    response = learner.get(f"/api/v1/courses/{COURSE}/graph")
    assert response.status_code == 200  # the earlier release is still served
    assert {c["id"] for c in response.data["concepts"]} == {"c1"}
    assert releases() == before
    assert proposal("p-bad")["status"] != "published"
    shown = instructor.get(f"/api/v1/courses/{COURSE}/knowledge/proposal")
    assert shown.status_code == 200
    assert shown.data["proposal_id"] == "p-bad" and reason in shown.data["publish_error"]


def test_a_failing_automatic_step_never_fails_the_read(course, monkeypatch):
    learner, instructor = course
    extraction("p-ok", [concept("A", ["ev-a"]), concept("B", ["ev-b"])], [edge("A", "B")])
    scored("p-ok", {"A": 90, "B": 90})

    def broken(*args, **kwargs):
        raise RuntimeError("database went away")

    monkeypatch.setattr(auto, "publish_release", broken)
    monkeypatch.setattr("apps.staff.bank.recheck_jobs", broken)
    assert learner.get(f"/api/v1/courses/{COURSE}/graph").status_code == 200
    assert learner.post(f"/api/v1/courses/{COURSE}/practice/next", {}, format="json").status_code == 200
    shown = instructor.get(f"/api/v1/courses/{COURSE}/knowledge/proposal")
    assert shown.status_code == 200 and shown.data["publish_error"] == auto.FAILED
    assert proposal("p-ok")["status"] == "pending"  # the savepoint rolled the acceptance back


def test_a_request_that_finds_the_step_running_skips_it(course):
    extraction("p-ok", [concept("A", ["ev-a"]), concept("B", ["ev-b"])], [edge("A", "B")])
    scored("p-ok", {"A": 90, "B": 90})
    params = connection.get_connection_params()
    other = psycopg.connect(host=params.get("host"), port=params.get("port"), dbname=params["dbname"],
                            user=params["user"], password=params.get("password"), autocommit=True)
    try:
        with tenant_context(), connection.cursor() as cursor:
            cursor.execute("SELECT current_setting('app.tenant_id')")
            key = f"{cursor.fetchone()[0]}:{COURSE}:auto-graph"
        other.execute("SELECT pg_advisory_lock(hashtext(%s))", [key])
        with tenant_context():
            assert auto.auto_publish_graph(COURSE) is None
        assert proposal("p-ok")["status"] == "pending"
    finally:
        other.close()
    with tenant_context():
        assert auto.auto_publish_graph(COURSE) is None
    assert proposal("p-ok")["status"] == "published"


def test_threshold_review_and_failed_scoring_control_concepts_and_links(course):
    from apps.knowledge.models import ConceptHistory
    from apps.knowledge.publication import run_publication_pass

    learner, instructor = course
    root = f"/api/v1/courses/{COURSE}/knowledge"
    path = f"{root}/confidence"
    graph_url = f"/api/v1/courses/{COURSE}/graph"
    extraction("p-review", [concept(c, ["ev-a"]) for c in "ABCDE"], [edge("A", c) for c in "BCDE"])
    scored("p-review", {"A": 90, "B": 70, "C": 60, "E": 55}, errors={"D": "provider_busy"})
    run_publication_pass()
    initial = instructor.get(path).data
    assert initial["threshold"] == 80
    assert {c["id"]: (c["status"], c["confidence"], c["scoring_error"]) for c in initial["concepts"]} == {
        "A": ("published", 90, None), "B": ("needs_approval", 70, None),
        "C": ("needs_approval", 60, None), "D": ("needs_approval", None, "provider_busy"),
        "E": ("needs_approval", 55, None),
    }
    assert learner.get(graph_url).data["edges"] == []
    draft_url = f"/api/v1/courses/{COURSE}/question-bank/drafts"
    assert instructor.post(draft_url, {"objective_ids": ["c:B"], "confirmed_calls": 1}, format="json").status_code == 404
    assert instructor.post(f"{root}/publish", {}, format="json").status_code == 409
    assert instructor.post(f"{root}/edges/review", {"proposal_id": "p-review", "accept": [],
                           "reject_concepts": ["A"]}, format="json").status_code == 409

    def decide(cid, decision):
        return instructor.post(f"{path}/p-review", {"concept_id": cid, "decision": decision}, format="json")

    assert decide("D", "approve").status_code == 409
    assert decide("A", "reject").status_code == 409
    assert decide("B", "approve").data["status"] == "awaiting_publication"
    run_publication_pass()
    assert instructor.post(draft_url, {"objective_ids": ["c:B"], "confirmed_calls": 1}, format="json").status_code == 202
    assert decide("C", "reject").data["status"] == "rejected"
    assert decide("C", "approve").status_code == 409
    assert instructor.post(draft_url, {"objective_ids": ["c:C"], "confirmed_calls": 1}, format="json").status_code == 404
    assert instructor.patch(path, {"threshold": 101}, format="json").status_code == 400
    assert instructor.patch(path, {"threshold": 50}, format="json").data["threshold"] == 50
    assert instructor.patch(path, {"threshold": 99}, format="json").data["threshold"] == 99
    assert instructor.get(path).data["threshold"] == 99
    graph = learner.get(graph_url).data
    assert {c["id"] for c in graph["concepts"]} == {"A", "B"}
    assert {(e["from"], e["to"]) for e in graph["edges"]} == {("A", "B")}
    with tenant_context():
        assert ConceptHistory.objects.filter(proposal_id="p-review", concept_id="A", kind="automatic_approval").exists()
        assert ConceptHistory.objects.filter(proposal_id="p-review", concept_id="B", kind="graph_release").exists()
        assert not ConceptHistory.objects.filter(proposal_id="p-review", concept_id="E", kind="graph_release").exists()


def test_preexisting_unscored_proposal_cannot_publish_and_has_no_scoring_job(course):
    learner, instructor = course
    extraction("p-legacy", [concept("Legacy", ["ev-a"])], [], owner=None)
    with tenant_context():
        assert not ConceptEvaluation.objects.filter(course_id=COURSE).exists()
    assert [c["id"] for c in learner.get(f"/api/v1/courses/{COURSE}/graph").data["concepts"]] == ["c1"]
    assert instructor.post(f"/api/v1/courses/{COURSE}/knowledge/publish", {}, format="json").status_code == 409


def test_failed_score_override_requires_justification_and_preserves_null_score(course):
    from apps.knowledge.models import ConceptHistory
    from apps.knowledge.publication import run_publication_pass

    learner, instructor = course
    extraction("p-failed", [concept("F", ["ev-a"])], [])
    scored("p-failed", {}, errors={"F": "provider_busy"})
    with tenant_context():
        ConceptEvaluation.objects.filter(proposal_id="p-failed").update(attempt_number=3)
    path = f"/api/v1/courses/{COURSE}/knowledge/confidence/p-failed"
    request = {"concept_id": "F", "decision": "approve"}
    assert instructor.post(path, request, format="json").status_code == 409
    result = instructor.post(path, {**request, "justification": "Checked the cited lecture page."}, format="json")
    assert result.status_code == 200 and result.data["confidence"] is None
    assert result.data["status"] == "awaiting_publication"
    run_publication_pass()
    graph = learner.get(f"/api/v1/courses/{COURSE}/graph").data
    assert "F" in {concept["id"] for concept in graph["concepts"]}
    with tenant_context():
        record = ConceptHistory.objects.get(proposal_id="p-failed", concept_id="F", kind="override_approve")
        assert record.detail["score"] is None
        assert record.detail["justification"] == "Checked the cited lecture page."


def test_revision_history_rejects_database_updates_and_deletes(course):
    from apps.knowledge.models import ConceptHistory

    extraction("p-history", [concept("A", ["ev-a"])], [])
    scored("p-history", {"A": 80})
    with tenant_context():
        history = ConceptHistory.objects.filter(proposal_id="p-history", kind="evaluation")
        assert history.count() == 1
        with pytest.raises(DatabaseError, match="Concept history is append-only"), transaction.atomic():
            history.update(detail={})
        with pytest.raises(DatabaseError, match="Concept history is append-only"), transaction.atomic():
            history.delete()
        assert history.get().detail["score"] == 80


def test_threshold_patch_cannot_interleave_with_a_classification_lock(course):
    _, instructor = course
    path = f"/api/v1/courses/{COURSE}/knowledge/confidence"
    with psycopg.connect(**connection.get_connection_params(), autocommit=True) as classifier:
        classifier.execute("SELECT pg_advisory_lock(hashtext(%s))", [f"notch:{COURSE}:auto-threshold"])
        assert instructor.patch(path, {"threshold": 65}, format="json").status_code == 409
        classifier.execute("SELECT pg_advisory_unlock(hashtext(%s))", [f"notch:{COURSE}:auto-threshold"])
    assert instructor.patch(path, {"threshold": 65}, format="json").status_code == 200
    extraction("p-new-threshold", [concept("A", ["ev-a"])], [])
    scored("p-new-threshold", {"A": 65})
    with tenant_context():
        row = ConceptEvaluation.objects.get(proposal_id="p-new-threshold")
        assert row.classifications["A"] == {"threshold": 65, "requires_review": False}


def test_background_graph_recovers_without_student_traffic(course, monkeypatch):
    from django.utils import timezone

    from apps.knowledge import publication
    from apps.knowledge.models import PublicationWork

    extraction("p-retry", [concept("A", ["ev-a"])], [])
    scored("p-retry", {"A": 90})
    initial = releases()
    with monkeypatch.context() as failure:
        failure.setattr(publication, "auto_publish_graph", lambda *_args, **_kwargs: "temporary failure")
        publication.run_publication_pass(kind="graph")
    assert releases() == initial
    with tenant_context():
        work = PublicationWork.objects.get(course_id=COURSE, kind="graph")
        assert work.failures == 1 and work.error == "temporary failure"
        PublicationWork.objects.filter(pk=work.pk).update(next_attempt=timezone.now())
    publication.run_publication_pass(kind="graph")
    assert releases() == initial + 1
    publication.run_publication_pass(kind="graph")
    assert releases() == initial + 1


def draft(record_id, **item):
    item = {"kind": "choice", "difficulty": "easy", "stem": BIL, "options": [{"id": "a", "label": BIL}, {"id": "b", "label": BIL}],
            "key": "a", "feedback": BIL, "rubric": BIL, "evidenceIds": ["e1"], "objectiveId": "obj:1", "conceptId": "c1",
            "familyId": f"family:{record_id}", "hints": [BIL], "approved": False, **item}
    data = {"kind": "question-bank", "status": "pending", "item": item,
            "settings": {"kind": item["kind"], "difficulty": item["difficulty"]}}
    sql("INSERT INTO records (tenant_id, id, kind, course_id, data) VALUES ('notch', %s, 'knowledge_proposal', %s, %s::jsonb)",
        [record_id, COURSE, json.dumps(data)])
    return {"id": record_id, "objective_id": "c1", "kind": "choice", "difficulty": "easy"}


def test_published_question_catalog_and_exam_style(course):
    learner, instructor = course
    base = f"/api/v1/courses/{COURSE}/question-bank"
    with tenant_context():
        repo = RecordRepository()
        repo.create_graph_release(COURSE, "bank-catalog-release", {
            "graph": {"concepts": [concept("P", ["ev-a"]), concept("E", ["ev-b"]), concept("Empty", [])], "edges": []},
            "publishedAt": "2026-12-01T00:00:00Z",
        })
        repo.create_objective(COURSE, "objective:c:P", {"objectiveId": "c:P", "conceptId": "P", "title": BIL})
    practice = draft("existing-catalog-item", conceptId="P", objectiveId="c:P", evidenceIds=["ev-a"])
    EngineJob.objects.create(
        kind="question_draft", course_id=COURSE, requested_by="auto-instructor", payload={},
        status="completed", idempotency_key="existing-question",
        result={"items": [{**practice, "objective_id": "P"}], "dropped": [], "tokens": 80},
    )
    style = {"style_notes": "Start with a short scenario.", "exemplars": ["A scenario followed by one question."]}
    assert learner.put(f"{base}/exam-style", style, format="json").status_code == 404
    assert instructor.put(f"{base}/exam-style", {**style, "exemplars": ["too short"]}, format="json").status_code == 400
    assert instructor.put(f"{base}/exam-style", style, format="json").data == style
    assert instructor.get(base).data["exam_style"] == style
    run = instructor.post(f"{base}/run", {
        "id": str(uuid.uuid4()), "bank": "exam", "objective_ids": ["c:E"],
        "kinds": {"choice": 1, "critique": 0, "transfer": 0},
        "difficulty": {"easy": 1, "medium": 0, "hard": 0}, "per_concept": 1, "confirmed_calls": 1,
    }, format="json")
    assert run.status_code == 202 and run.data["bank"] == "exam"
    job = EngineJob.objects.get(course_id=COURSE, payload__bank="exam")
    assert job.payload["settings"]["styleNotes"] == style["style_notes"]
    assert job.payload["settings"]["exemplars"] == style["exemplars"]
    exam = draft("exam-catalog-item", conceptId="E", objectiveId="c:E", evidenceIds=["ev-b"])
    job.status = "completed"
    job.result = {"items": [{**exam, "objective_id": "E"}], "dropped": [], "tokens": 80}
    job.save(update_fields=["status", "result"])
    summary = instructor.get(base).data
    assert summary["banks"]["practice"]["by_concept"]["c:P"] == 1
    assert summary["banks"]["practice"]["by_type"] == {"choice": 2}
    assert summary["banks"]["exam"]["by_difficulty"] == {"easy": 1}
    assert summary["banks"]["exam"]["by_concept"] == {"c:E": 1}
    assert summary["coverage"]["objectives_total"] == 3
    assert "c:Empty" in {entry["id"] for entry in summary["catalog"]["concepts"]}
    assert learner.get(f"{base}/items").status_code == 404
    first = instructor.get(f"{base}/items?limit=1").data
    rest = instructor.get(f"{base}/items", {"cursor": first["next_cursor"]}).data
    items = {item["id"]: item for item in first["items"] + rest["items"]}
    assert len(items) == 3
    exam_item = items["item-exam-catalog-item"]
    practice_item = items["item-existing-catalog-item"]
    assert exam_item["bank"] == "exam"
    assert exam_item["sources"][0]["page"] == 2 and exam_item["sources"][0]["excerpt"]
    assert practice_item["bank"] == "practice" and practice_item["sources"][0]["page"] == 1
    with tenant_context():
        repo = RecordRepository()
        assert repo.get_item(COURSE, "item-existing-catalog-item").data.bank is None
        assert repo.get_item(COURSE, "item-exam-catalog-item").data.bank == "exam"
        assert "c:E" not in {objective.data.objectiveId for objective in repo.list_objectives(COURSE)}
    assert learner.post(f"/api/v1/courses/{COURSE}/practice/next", {"objective_id": "c:E"}, format="json").status_code == 404


def test_background_approves_checked_drafts_and_drops_failing_ones(course):
    from apps.knowledge.publication import run_publication_pass

    learner, _ = course
    good, bad = draft("qd-good"), draft("qd-bad", evidenceIds=["not-approved"])
    EngineJob.objects.create(kind="question_draft", course_id=COURSE, requested_by="auto-instructor",
                             payload={}, status="completed", idempotency_key="auto-drafts-test",
                             result={"items": [good, bad], "dropped": [], "tokens": 0})
    assert learner.post(f"/api/v1/courses/{COURSE}/practice/next", {}, format="json").status_code == 200
    with tenant_context():
        assert RecordRepository().get_item(COURSE, "item-qd-good") is None
    run_publication_pass()
    with tenant_context():
        repo = RecordRepository()
        item = repo.get_item(COURSE, "item-qd-good")
        assert item is not None and item.data.approved is True
        assert repo.get_item(COURSE, "item-qd-bad") is None
        assert not RefRecord.objects.filter(kind="knowledge_proposal", id="qd-bad").exists()
    assert AuditEvent.objects.filter(actor=None, action="staff.question_draft_auto_approved").count() == 1
    # Idempotent on the next read.
    assert learner.post(f"/api/v1/courses/{COURSE}/practice/next", {}, format="json").status_code == 200
    assert AuditEvent.objects.filter(actor=None, action="staff.question_draft_auto_approved").count() == 1


def test_backfill_command_approves_pending_pages_once_and_keeps_unreadable_pages_out(course):
    from io import StringIO

    from django.core.management import call_command

    sql("INSERT INTO material_versions (tenant_id, id, course_id, source_key, title, role, hash, rights, status) "
        "VALUES ('notch', 'mv-old', %s, 'LECTURE-OLDOLDOLDOLD', 'Old', 'instructor', 'h-old', %s, 'pending')",
        [COURSE, json.dumps({"sendToModel": False, "displayExcerpt": False})])
    for chunk, status in (("old-1", "pending"), ("old-2", "pending"), ("old-3", "quarantined")):
        sql("INSERT INTO evidence_chunks (tenant_id, id, version_id, course_id, page, text_content, status) "
            "VALUES ('notch', %s, 'mv-old', %s, 1, 'Old page text.', %s)", [chunk, COURSE, status])
    out = StringIO()
    call_command("approve_pending_materials", stdout=out)
    assert "Approved 2 pages in 1 materials." in out.getvalue()
    with tenant_context(), connection.cursor() as cursor:
        cursor.execute("SELECT id, status FROM evidence_chunks WHERE version_id = 'mv-old' ORDER BY id")
        assert cursor.fetchall() == [("old-1", "approved"), ("old-2", "approved"), ("old-3", "quarantined")]
        cursor.execute("SELECT status, rights FROM material_versions WHERE id = 'mv-old'")
        status, rights = cursor.fetchone()
        rights = json.loads(rights) if isinstance(rights, str) else rights
        assert status == "published" and rights["sendToModel"] is True and rights["displayExcerpt"] is True
    again = StringIO()
    call_command("approve_pending_materials", stdout=again)
    assert "Approved 0 pages in 0 materials." in again.getvalue()
