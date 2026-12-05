import json
from pathlib import Path


def test_student_portal_fixture_contract():
    fixture = json.loads((Path(__file__).parent / "fixtures/student-portal-v1.json").read_text())
    assert fixture["version"] == 1 and fixture["fixture_only"] is True
    actors = {actor["id"]: actor for actor in fixture["actors"]}
    released = {node["id"] for node in fixture["objectives"] if node["released"]}
    sources = {source["id"]: source for source in fixture["sources"]}
    assert set(fixture["prerequisite"].values()) <= released
    assert {item["purpose"] for item in fixture["items"]} == {"practice", "diagnosis"}
    assert all(item["approved"] and item["objective"] in released for item in fixture["items"])
    assert {case["outcome"] for case in fixture["diagnosis_cases"]} == {None, "CONFIRMED", "CLEARED", "INCONCLUSIVE"}
    for activity in fixture["activities"]:
        assert activity["objective"] in released
        assert activity["evidence"] == "exploration_only"
        source = sources[activity["source"]]
        eligible = source["published"] and source["student_display"] and bool(activity["configuration"]["steps"])
        assert eligible == (activity["expected"] == "eligible")
    for case in fixture["authorization_cases"]:
        assert actors[case["actor"]]["enrolled"]
        assert case["protected_exam"] or case["consent"] == "withdrawn"
