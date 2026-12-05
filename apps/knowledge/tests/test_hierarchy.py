"""Sub-concept hierarchy (`part_of`) integrity at review and publication.

Decisions: the hierarchy is a DAG (several parents allowed, any depth) and must stay acyclic. A cycle
is refused at instructor review and again at every publication, manual or automatic; an instructor
approval never overrides it. Hierarchy and prerequisites are independent relations.
"""

import psycopg
import pytest
from django.db import connection

from apps.core.middleware import tenant_context
from apps.knowledge.tests.test_auto import (  # noqa: F401
    COURSE,
    concept,
    course,
    edge,
    extraction,
    proposal,
    releases,
    scored,
)
from apps.learning.tests.test_api import student  # noqa: F401

pytestmark = pytest.mark.django_db
ROOT = f"/api/v1/courses/{COURSE}/knowledge"


def part_of(child, parent, evidence=("ev-a",)):
    return {**edge(child, parent, evidence), "type": "part_of"}


def published_edges(learner):
    return {(e["from"], e["to"], e["type"]) for e in learner.get(f"/api/v1/courses/{COURSE}/graph").data["edges"]}


def test_multi_level_hierarchy_with_shared_sub_concept_is_published(course):  # noqa: F811
    from apps.knowledge.publication import run_publication_pass

    learner, _ = course
    concepts = [concept(cid, ["ev-a"]) for cid in ("P1", "P2", "S", "S2")]
    edges = [part_of("S", "P1"), part_of("S", "P2"), part_of("S2", "S"), edge("S", "P1")]
    extraction("p-dag", concepts, edges)
    scored("p-dag", {cid: 95 for cid in ("P1", "P2", "S", "S2")})
    run_publication_pass()
    assert proposal("p-dag")["status"] == "published"
    assert published_edges(learner) >= {
        ("S", "P1", "part_of"), ("S", "P2", "part_of"), ("S2", "S", "part_of"), ("S", "P1", "prerequisite"),
    }


def test_hierarchy_cycle_is_refused_by_automatic_publication_and_shown_to_the_instructor(course):  # noqa: F811
    from apps.knowledge.publication import run_publication_pass

    learner, instructor = course
    before = releases()
    extraction("p-loop", [concept(cid, ["ev-a"]) for cid in "ABC"], [part_of("A", "B"), part_of("B", "C"), part_of("C", "A")])
    scored("p-loop", {"A": 95, "B": 95, "C": 95})
    run_publication_pass()
    assert releases() == before and proposal("p-loop")["status"] != "published"
    assert not {e for e in published_edges(learner) if e[2] == "part_of"}
    assert "hierarchy" in instructor.get(f"{ROOT}/confidence").data["publish_error"]


def test_instructor_approval_cannot_publish_a_hierarchy_cycle(course):  # noqa: F811
    from apps.knowledge.publication import run_publication_pass

    _, instructor = course
    before = releases()
    extraction("p-approved-loop", [concept("A", ["ev-a"]), concept("B", ["ev-b"])], [part_of("A", "B"), part_of("B", "A")])
    scored("p-approved-loop", {"A": 40, "B": 40})
    for cid in "AB":
        response = instructor.post(f"{ROOT}/confidence/p-approved-loop", {"concept_id": cid, "decision": "approve"}, format="json")
        assert response.data["status"] == "awaiting_publication"
    run_publication_pass()
    assert releases() == before and proposal("p-approved-loop")["status"] != "published"
    assert instructor.post(f"{ROOT}/publish", {}, format="json").status_code == 409


def test_review_refuses_a_hierarchy_cycle_but_allows_a_sub_concept_prerequisite_of_its_parent(course):  # noqa: F811
    _, instructor = course
    concepts = [concept("A", ["ev-a"]), concept("B", ["ev-b"])]
    extraction("p-review-loop", concepts, [edge("A", "B"), {**edge("B", "A"), "type": "related"}])
    retyped = {"proposal_id": "p-review-loop", "accept": [
        {"from": "A", "to": "B", "type": "part_of"}, {"from": "B", "to": "A", "type": "part_of"},
    ]}
    response = instructor.post(f"{ROOT}/edges/review", retyped, format="json")
    assert response.status_code == 400 and response.data["error"]["details"] == {"detail": ["hierarchy_cycle"]}
    assert proposal("p-review-loop")["status"] == "pending"
    # A is part of B and also its prerequisite: two different relations, no cycle in either.
    mixed = {"proposal_id": "p-review-loop", "accept": [
        {"from": "A", "to": "B", "type": "prerequisite"}, {"from": "B", "to": "A", "type": "related"},
    ]}
    extraction("p-review-mixed", concepts, [edge("A", "B"), {**edge("A", "B"), "type": "part_of"}])
    assert instructor.post(f"{ROOT}/edges/review", mixed, format="json").status_code == 200
    both = {"proposal_id": "p-review-mixed", "accept": [{"from": "A", "to": "B", "type": "part_of"}]}
    assert instructor.post(f"{ROOT}/edges/review", both, format="json").status_code == 200


def test_review_and_publication_wait_for_a_concurrent_graph_change(course):  # noqa: F811
    _, instructor = course
    extraction("p-locked", [concept("A", ["ev-a"]), concept("B", ["ev-b"])], [edge("A", "B")])
    body = {"proposal_id": "p-locked", "accept": [{"from": "A", "to": "B", "type": "part_of"}]}
    with tenant_context(), connection.cursor() as cursor:
        cursor.execute("SELECT current_setting('app.tenant_id')")
        key = f"{cursor.fetchone()[0]}:{COURSE}:auto-graph"
    params = connection.get_connection_params()
    with psycopg.connect(host=params.get("host"), port=params.get("port"), dbname=params["dbname"],
                         user=params["user"], password=params.get("password"), autocommit=True) as other:
        other.execute("SELECT pg_advisory_lock(hashtext(%s))", [key])
        assert instructor.post(f"{ROOT}/edges/review", body, format="json").status_code == 409
        assert instructor.post(f"{ROOT}/publish", {}, format="json").status_code == 409
        assert proposal("p-locked")["status"] == "pending"
        other.execute("SELECT pg_advisory_unlock(hashtext(%s))", [key])
    assert instructor.post(f"{ROOT}/edges/review", body, format="json").status_code == 200
