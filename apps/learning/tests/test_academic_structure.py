"""Academic structure characterization (Person 2 handover, step 01).

Pins existing behaviour only, with no product change:
- two courses keep separate structures, and a course the student cannot access is a 404;
- practical sessions (labs, workshops, ...) are instructor material grouped by their own source and title;
- `part_of` (hierarchy) is not a prerequisite, and prerequisites are not hierarchy;
- a prerequisite cycle across two courses that share a concept identity is refused by the knowledge index;
- a release that is not published never reaches the student structure.
"""

import pytest
from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts.services import accept_consent
from apps.core.middleware import tenant_context
from apps.learning.domain.prerequisites import (
    hierarchy,
    prerequisite_walk,
    sub_concepts,
)
from apps.learning.models import InteractionEvent
from apps.learning.tests.test_learning_page import (  # noqa: F401
    COURSE,
    ROOT,
    engine_rows,
    history,
    student,
)
from apps.reference.models import RefCourseAccess, RefEvidenceChunk, RefMaterialVersion
from apps.reference.records import RecordRepository
from apps.staff.models import MaterialOrder

pytestmark = pytest.mark.django_db
OTHER = "L13"
OTHER_ROOT = f"/api/v1/courses/{OTHER}/learning/"
BIL = {"ar": "ع", "en": "x"}


def graph(concepts, edges, published=True):
    data = {"graph": {
        "concepts": [{"id": cid, "label": {"ar": f"{cid}-ar", "en": cid}, "evidenceIds": evidence} for cid, evidence in concepts],
        "edges": [{"from": src, "to": dst, "type": kind, "reason": BIL} for src, dst, kind in edges],
    }}
    if published:
        data["publishedAt"] = "2026-12-01T00:00:00Z"
    return data


def top_nodes(structure):
    top = [node for lecture in structure["lectures"] for node in lecture["concepts"]] + structure["unassigned"]
    return {node["concept_id"]: node for node in top}


def concept_ids(structure):
    top = top_nodes(structure).values()
    return {node["concept_id"] for node in top} | {sub["concept_id"] for node in top for sub in node["sub_concepts"]}


@pytest.fixture
def other_course(student):  # noqa: F811
    """L13 shares concept identity T with L12 but has its own sub-concept, a lecture and a lab."""
    with tenant_context():
        repo = RecordRepository()
        repo.create_course(OTHER, {"code": OTHER, "title": {"ar": "Other", "en": "Other"}})
        repo.create_graph_release(OTHER, "release:13", graph(
            [("T", ["o-lec"]), ("Y", ["o-lab"]), ("W", ["o-lab"])],
            [("Y", "T", "part_of"), ("T", "W", "prerequisite")],
        ))
    engine_rows(
        (RefMaterialVersion, {"id": "mv-o-lec", "course_id": OTHER, "source_key": "O-LEC-1", "title": "Lecture 1", "role": "instructor", "hash": "o1", "created_at": timezone.now()}),
        (RefMaterialVersion, {"id": "mv-o-lab", "course_id": OTHER, "source_key": "O-LAB-1", "title": "Lab 1: Measurements", "role": "instructor", "hash": "o2", "created_at": timezone.now(), "metadata": {"session_type": "lab"}}),
        (RefEvidenceChunk, {"id": "o-lec", "version_id": "mv-o-lec", "course_id": OTHER, "text_content": "x"}),
        (RefEvidenceChunk, {"id": "o-lab", "version_id": "mv-o-lab", "course_id": OTHER, "text_content": "x"}),
    )
    return student


def enroll_in_other(client):
    account = client.handler._force_user
    with tenant_context():
        RefCourseAccess.objects.create(tenant_id=settings.NOTCH_TENANT_ID, user_id=account.ref_user_id,
                                       course_id=OTHER, access_role="student", active=True)
    accept_consent(account, OTHER, settings.CONSENT_VERSION)


def test_two_courses_keep_separate_structures_and_unauthorized_course_is_404(other_course):
    assert other_course.get(OTHER_ROOT + "structure").status_code == 404
    own = other_course.get(ROOT + "structure").data
    assert own["release_id"] == "release:12"
    assert "Y" not in concept_ids(own) and "W" not in concept_ids(own)

    enroll_in_other(other_course)
    other = other_course.get(OTHER_ROOT + "structure")
    assert other.status_code == 200, other.data
    assert other.data["release_id"] == "release:13"
    assert concept_ids(other.data) == {"T", "Y", "W"}
    # The shared identity T keeps each course's own hierarchy: S under T in L12, Y under T in L13.
    assert [sub["concept_id"] for sub in top_nodes(other.data)["T"]["sub_concepts"]] == ["Y"]
    own = other_course.get(ROOT + "structure").data
    assert [sub["concept_id"] for sub in top_nodes(own)["T"]["sub_concepts"]] == ["S"]


def test_practical_session_has_its_own_type_source_and_title(other_course):
    enroll_in_other(other_course)
    data = other_course.get(OTHER_ROOT + "structure").data
    # The label stays the material's own title; the session type is separate, and material
    # imported without one (Lecture 1 here) is a lecture.
    assert [(lecture["key"], lecture["title"], lecture["session_type"]) for lecture in data["lectures"]] == [
        ("O-LAB-1", "Lab 1: Measurements", "lab"), ("O-LEC-1", "Lecture 1", "lecture"),
    ]
    by_key = {lecture["key"]: [node["concept_id"] for node in lecture["concepts"]] for lecture in data["lectures"]}
    # Y cites the lab, but as a sub-concept of T it is shown under T's lecture, not as its own lab entry.
    assert by_key == {"O-LEC-1": ["T"], "O-LAB-1": ["W"]}


def test_structure_sessions_follow_instructor_academic_order(other_course):
    enroll_in_other(other_course)
    author = other_course.handler._force_user
    with tenant_context():
        MaterialOrder.objects.create(course_id=OTHER, source_key="O-LEC-1", lecture_number=1, updated_by=author)
        MaterialOrder.objects.create(course_id=OTHER, source_key="O-LAB-1", lecture_number=2, updated_by=author)

    data = other_course.get(OTHER_ROOT + "structure").data
    assert [(row["key"], row["academic_order"]) for row in data["lectures"]] == [
        ("O-LEC-1", 1), ("O-LAB-1", 2),
    ]


def test_hierarchy_and_prerequisites_are_separate_relations():
    edges = [("A", "T", "prerequisite"), ("S", "T", "part_of"), ("S2", "S", "part_of"), ("S", "U", "part_of"), ("P", "S", "prerequisite")]
    prerequisites = [(src, dst) for src, dst, kind in edges if kind == "prerequisite"]
    part_of = [(src, dst) for src, dst, kind in edges if kind == "part_of"]
    # A sub-concept is not a prerequisite of its parent, and a parent's prerequisite is not its child's.
    assert [step["concept_id"] for step in prerequisite_walk("T", prerequisites)] == ["A"]
    assert [step["concept_id"] for step in prerequisite_walk("S", prerequisites)] == ["P"]
    # Every depth is listed under each top-level ancestor; a shared sub-concept appears under all of them.
    assert sub_concepts(["T", "A", "S", "S2", "U", "P"], part_of) == {"T": ["S", "S2"], "A": [], "U": ["S", "S2"], "P": []}
    # A part_of cycle with no top-level ancestor (only in releases published before the cycle check): both stay top level.
    assert sub_concepts(["X", "Y"], [("X", "Y"), ("Y", "X")]) == {"X": [], "Y": []}


def test_hierarchy_keeps_depth_parents_and_one_entry_per_top_level_concept():
    concepts = ["R", "A", "B", "D", "E", "Q"]
    # R has A and B; D is under both A and B (a diamond inside R) and under Q; E is under D.
    part_of = [("A", "R"), ("B", "R"), ("D", "A"), ("D", "B"), ("D", "Q"), ("E", "D")]
    nested = hierarchy(concepts, part_of)
    assert set(nested) == {"R", "Q"}
    assert nested["R"] == [
        {"concept_id": "A", "parent_id": "R", "depth": 1, "parent_ids": ["R"]},
        {"concept_id": "B", "parent_id": "R", "depth": 1, "parent_ids": ["R"]},
        {"concept_id": "D", "parent_id": "A", "depth": 2, "parent_ids": ["A", "B", "Q"]},
        {"concept_id": "E", "parent_id": "D", "depth": 3, "parent_ids": ["D"]},
    ]
    assert nested["Q"] == [
        {"concept_id": "D", "parent_id": "Q", "depth": 1, "parent_ids": ["A", "B", "Q"]},
        {"concept_id": "E", "parent_id": "D", "depth": 2, "parent_ids": ["D"]},
    ]


def test_cross_course_prerequisite_cycle_is_refused_by_the_knowledge_index(student):  # noqa: F811
    with tenant_context():
        repo = RecordRepository()
        repo.create_course(OTHER, {"code": OTHER, "title": BIL})
        # A prerequisite on a concept identity shared with L12 is accepted when it closes no cycle.
        repo.create_graph_release(OTHER, "release:13", graph([("T", ["e1"]), ("W", ["e1"])], [("T", "W", "prerequisite")]))
        # L12 already publishes A -> T; T -> A in L13 closes a cycle through the shared identities.
        with pytest.raises(IntegrityError) as caught, transaction.atomic():
            repo.create_graph_release(OTHER, "release:13b", graph([("T", ["e1"]), ("A", ["e1"])], [("T", "A", "prerequisite")]))
        assert repo.latest_graph_release(OTHER).id == "release:13"
    assert caught.value.__cause__.diag.constraint_name == "km_prerequisite_acyclic"


def test_unpublished_release_never_reaches_the_structure(student):  # noqa: F811
    with tenant_context():
        RecordRepository().create_graph_release(COURSE, "release:draft", graph(
            [("T", ["e2"]), ("Hidden", ["e2"])], [("Hidden", "T", "part_of")], published=False,
        ))
    data = student.get(ROOT + "structure").data
    assert data["release_id"] == "release:12"
    assert "Hidden" not in concept_ids(data)


def test_shared_sub_concept_is_one_concept_under_every_parent(student):  # noqa: F811
    """S is part of T and of U, S2 is part of S, and S is also a prerequisite of T (decisions 2, 4, 5, 6)."""
    with tenant_context():
        RecordRepository().create_graph_release(COURSE, "release:shared", graph(
            [("T", ["e2"]), ("U", ["e2"]), ("S", ["e1"]), ("S2", ["e1"])],
            [("S", "T", "part_of"), ("S", "U", "part_of"), ("S2", "S", "part_of"), ("S", "T", "prerequisite")],
        ))
    history(student, S="111", S2="111")
    data = student.get(ROOT + "structure").data
    assert data["release_id"] == "release:shared"
    top = top_nodes(data)
    assert set(top) == {"T", "U"}
    under = {cid: {sub["concept_id"]: sub for sub in top[cid]["sub_concepts"]} for cid in ("T", "U")}
    assert list(under["T"]) == list(under["U"]) == ["S", "S2"]
    # One concept: identical identity, objective, mastery and state wherever it appears; only the
    # parent-specific context (the parent it is shown under) differs.
    def concept_only(sub):
        return {key: value for key, value in sub.items() if key != "parent_id"}

    assert concept_only(under["T"]["S"]) == concept_only(under["U"]["S"])
    assert under["T"]["S2"] == under["U"]["S2"]
    assert (under["T"]["S"]["parent_id"], under["U"]["S"]["parent_id"]) == ("T", "U")
    assert under["T"]["S"]["objective_id"] == "c:S" and under["T"]["S"]["evidence_band"] == "mastered"
    assert (under["T"]["S"]["shared"], under["T"]["S"]["parent_ids"], under["T"]["S"]["depth"]) == (True, ["T", "U"], 1)
    assert (under["T"]["S2"]["shared"], under["T"]["S2"]["parent_id"], under["T"]["S2"]["depth"]) == (False, "S", 2)
    # Coverage is derived progress: every sub-concept counted once, while the parent's own mastery
    # still needs direct evidence (none yet), so the parent is not completed.
    for cid in ("T", "U"):
        assert top[cid]["sub_concept_coverage"] == {"mastered": 2, "total": 2}
        assert (top[cid]["n_evidence"], top[cid]["evidence_band"]) == (0, "not_assessed")
        assert top[cid]["state"] != "completed"
    # A sub-concept is a prerequisite of its parent, which only warns: the parent stays reachable.
    assert top["T"]["prerequisite_ids"] == ["S"] and top["T"]["state"] == "available"


def test_evidence_on_a_shared_sub_concept_is_recorded_once_and_not_given_to_its_parents(student):  # noqa: F811
    with tenant_context():
        RecordRepository().create_graph_release(COURSE, "release:shared", graph(
            [("T", ["e2"]), ("U", ["e2"]), ("S", ["e1"])], [("S", "T", "part_of"), ("S", "U", "part_of")],
        ))
    history(student, S="11")
    events = InteractionEvent.objects.filter(learner__course_id=COURSE, event_type="answer_submitted")
    assert sorted(events.values_list("objective_id", flat=True)) == ["c:S", "c:S"]
    top = top_nodes(student.get(ROOT + "structure").data)
    shared = [sub for cid in ("T", "U") for sub in top[cid]["sub_concepts"]]
    assert [sub["n_evidence"] for sub in shared] == [2, 2]  # the same two answers, not four
    assert all(top[cid]["n_evidence"] == 0 for cid in ("T", "U"))
