import pytest

from apps.reference.managers import repository_insert
from apps.reference.models import RefRecord
from apps.reference.records import RecordRepository, RecordValidationError
from apps.reference.schemas import FacultyData

pytestmark = pytest.mark.django_db

REFUSED_KINDS = [
    "attempt", "state", "delivery", "tutor_memory", "event", "review", "submission",
    "recommendation", "portfolio", "knowledge_proposal", "concept", "tree_layout", "anything-else",
]
DENIED_KEYS = [
    "elapsedMs", "elapsed_ms", "email", "university_email", "learner_id", "learnerId",
    "user_id", "userId", "student_id", "studentId", "password",
]
ALLOWED_ITEM_KEYS = ["answer", "explanation", "rubric", "feedback", "key", "steps", "options"]


def bil(text="t"):
    return {"ar": f"ar {text}", "en": text}


def objective(**extra):
    return {"objectiveId": "c:x", "title": bil("X"), "fixture": False, **extra}


def item(**extra):
    return {
        "kind": "choice", "difficulty": "easy", "stem": bil("q"),
        "options": [{"id": "a", "label": bil("A")}, {"id": "b", "label": bil("B")}],
        "key": "a", "feedback": bil("f"), "rubric": bil("r"), "hints": [],
        "evidenceIds": ["e1"], "objectiveId": "c:x", **extra,
    }


@pytest.fixture
def repo(tenant_ctx):
    return RecordRepository()


def stored(kind):
    return RefRecord.objects.filter(kind=kind).count()


@pytest.mark.parametrize("kind", REFUSED_KINDS)
def test_repository_refuses_every_other_kind(repo, kind):
    with pytest.raises(RecordValidationError):
        repo._insert(kind, "CT02", "x1", FacultyData, {"name": bil()})
    row = RefRecord(tenant_id="notch", id="x2", kind=kind, course_id="CT02", data={})
    with repository_insert("records"), pytest.raises(RecordValidationError):
        row.save(force_insert=True)
    assert stored(kind) == 0


def test_every_allowed_kind_still_writes(repo):
    repo.create_faculty("faculty:a", {"name": bil()})
    repo.create_major("major:a", {"name": bil(), "facultyId": "faculty:a"})
    repo.create_course("CA", {"code": "C", "title": bil(), "majorId": "major:a"})
    repo.create_objective("CA", "objective:c:x", objective())
    repo.create_item("CA", "item-1", item())
    repo.save_qb_settings("CA", {"kinds": {"choice": 1, "critique": 0, "open": 0, "transfer": 0},
                                 "difficulty": {"easy": 1, "medium": 0, "hard": 0}, "perConcept": 1})
    repo.create_knowledge_review("CA", "r1", None, {"proposalId": "p", "status": "approved", "previous": {}, "edited": False})
    assert stored("knowledge_review") == 1 and stored("qb_settings") == 1


@pytest.mark.parametrize("key", DENIED_KEYS)
def test_denied_key_rejected_at_top_level_and_nested(repo, key):
    for variant in (key, key.upper(), key.lower()):
        with pytest.raises(RecordValidationError):
            repo.create_objective("CT02", "o-top", objective(**{variant: "x"}))
        nested = {"a": [{"b": {variant: "x"}}]}
        with pytest.raises(RecordValidationError):
            repo.create_objective("CT02", "o-nested", objective(note=nested))
        with pytest.raises(RecordValidationError):
            repo.create_item("CT02", "i-list", item(extraList=[[{variant: 1}]]))
    assert stored("objective") == 0 and stored("item") == 0


def test_denied_key_in_graph_release_and_review_and_save(repo):
    graph = {"concepts": [{"id": "a", "label": bil(), "evidenceIds": ["e"], "aliases": []}], "edges": []}
    with pytest.raises(RecordValidationError):
        repo.create_graph_release("CT02", "g", {"graph": graph, "coverage": {"owner": {"userId": "u"}}})
    with pytest.raises(RecordValidationError):
        repo.create_knowledge_review("CT02", "r", None, {"proposalId": "p", "status": "s", "previous": {"email": "x"}, "edited": False})
    row = RefRecord(tenant_id="notch", id="s1", kind="item", course_id="CT02", data={"x": [{"password": "p"}]})
    with repository_insert("records"), pytest.raises(RecordValidationError):
        row.save(force_insert=True)


def test_denied_key_rejected_when_updating_qb_settings(repo):
    base = {"kinds": {"choice": 1, "critique": 0, "open": 0, "transfer": 0},
            "difficulty": {"easy": 1, "medium": 0, "hard": 0}, "perConcept": 1}
    repo.save_qb_settings("CT02", base)
    with pytest.raises(RecordValidationError):
        repo.save_qb_settings("CT02", {**base, "future": {"learner_id": "x"}})


@pytest.mark.parametrize("key", ALLOWED_ITEM_KEYS)
def test_allowed_item_content_keys_pass(repo, key):
    values = {"answer": "free text", "explanation": "free text", "rubric": bil("r2"), "feedback": bil("f2"),
              "key": "b", "steps": [bil("s1"), bil("s2")],
              "options": [{"id": "a", "label": bil("A")}, {"id": "b", "label": bil("B")}]}
    extra = {key: values[key]}
    repo.create_item("CT02", f"item-{key}", item(**extra))
    assert repo.get_item("CT02", f"item-{key}") is not None


def test_answer_and_explanation_pass_inside_nested_item_content(repo):
    repo.create_item("CT02", "item-n", item(extra={"answer": "a", "explanation": {"en": "e"}}))
    assert repo.get_item("CT02", "item-n").data.extra["extra"]["answer"] == "a"


FIELDS = ["tenant_id", "id", "kind", "course_id", "data"]


def record_row(kind="item", data=None):
    return RefRecord(tenant_id="notch", id="q1", kind=kind, course_id="CT02", data=data or {})


@pytest.mark.parametrize("kind", REFUSED_KINDS)
def test_queryset_insert_under_permit_refuses_other_kinds(tenant_ctx, kind):
    for manager in (RefRecord.objects, RefRecord._base_manager):
        with repository_insert("records"), pytest.raises(RecordValidationError):
            manager.all()._insert([record_row(kind)], FIELDS)
    assert stored(kind) == 0


@pytest.mark.parametrize("key", DENIED_KEYS)
def test_queryset_insert_under_permit_refuses_denied_keys(tenant_ctx, key):
    for data in ({key: "x"}, {"a": [{"b": {key.upper(): "x"}}]}):
        for manager in (RefRecord.objects, RefRecord._base_manager):
            with repository_insert("records"), pytest.raises(RecordValidationError):
                manager.all()._insert([record_row(data=data)], FIELDS)
    assert stored("item") == 0


def test_bulk_paths_stay_closed_under_the_permit(tenant_ctx):
    from apps.reference.managers import ReadOnlyError

    with repository_insert("records"):
        with pytest.raises(ReadOnlyError):
            RefRecord.objects.bulk_create([record_row()])
        with pytest.raises(ReadOnlyError):
            RefRecord.objects.create(tenant_id="notch", id="q2", kind="item")
    assert stored("item") == 0


def valid_item(**changes):
    return {
        "kind": "choice", "difficulty": "easy", "stem": bil("q"),
        "options": [{"id": "a", "label": bil("A")}], "key": "a", "feedback": bil("f"), "rubric": bil("r"),
        "evidenceIds": ["e1"], "objectiveId": "c:x", **changes,
    }


INVALID_PAYLOADS = [
    ("course", {"code": "C", "majorId": "m"}),                      # no title
    ("faculty", {"name": {"ar": "", "en": "x"}}),
    ("major", {"name": bil()}),                                      # no facultyId
    ("objective", {"objectiveId": "c:x"}),                           # no title
    ("item", valid_item(kind="open")),                               # D18
    ("item", valid_item(evidenceIds=[])),
    ("item", valid_item(options=[{"id": "BAD!", "label": bil()}])),
    ("graph_release", {"graph": {"concepts": [], "edges": []}}),
    ("qb_settings", {"kinds": {"choice": 1, "critique": 0, "open": 2, "transfer": 0},   # D18
                     "difficulty": {"easy": 1, "medium": 0, "hard": 0}, "perConcept": 1}),
    ("qb_settings", {"kinds": {"choice": 1, "critique": 0, "open": 0, "transfer": 0},
                     "difficulty": {"easy": 1, "medium": 0, "hard": 0}, "perConcept": 9}),
    ("knowledge_review", {"proposalId": "p", "status": "approved"}),  # no previous / edited
]


@pytest.mark.parametrize(("kind", "data"), INVALID_PAYLOADS, ids=lambda v: v if isinstance(v, str) else "payload")
def test_queryset_insert_under_permit_refuses_invalid_payloads(tenant_ctx, kind, data):
    for manager in (RefRecord.objects, RefRecord._base_manager):
        with repository_insert("records"), pytest.raises(RecordValidationError):
            manager.all()._insert([record_row(kind, data)], FIELDS)
    row = record_row(kind, data)
    with repository_insert("records"), pytest.raises(RecordValidationError):
        row.save(force_insert=True)
    assert stored(kind) == 0


def test_valid_payload_still_inserts_under_the_permit(tenant_ctx):
    row = record_row("item", valid_item())
    with repository_insert("records"):
        row.save(force_insert=True)
    assert stored("item") == 1
