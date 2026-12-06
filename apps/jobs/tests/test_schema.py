"""JSON Schema files (engine/schemas) and the small validator both sides share (T-07)."""

import json

import pytest

from apps.jobs import schema

PREREQ = {"lecture_source_key": "LECTURE-0123456789AB", "lecture_only_allowed": True, "recheck_published": False}
SETTINGS = {
    "kinds": {"choice": 3, "critique": 1, "open": 0, "transfer": 0},
    "difficulty": {"easy": 1, "medium": 2, "hard": 1},
    "perConcept": 3, "styleNotes": "", "exemplars": [],
}
UUID = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b"
UPLOAD = {"upload_id": UUID, "course_id": "CET351", "file_name": "l1.pdf", "content_type": "application/pdf",
          "sha256": "a" * 64, "size_bytes": 10, "locale": "en", "kind": "lecture", "title": "Lecture 1",
          "revision_of": "mv-0", "source_key": "LECTURE-0123456789AB", "rights_confirmed": True,
          "rights_reference": "own slides"}


def test_every_kind_has_a_payload_and_result_schema_with_supported_keywords():
    files = sorted(p.name for p in schema.SCHEMA_DIR.glob("*.json"))
    assert files == sorted(f"{k}.{part}.json" for k in schema.KINDS for part in ("payload", "result"))
    for kind in schema.KINDS:
        for part in ("payload", "result"):
            assert schema.unsupported_keywords(schema.load(kind, part)) == set(), (kind, part)


@pytest.mark.parametrize(
    "kind,payload",
    [
        ("prerequisite_extract", PREREQ),
        ("build_request", {"action": "create", "document_ids": ["mv-1"], "locale": "en"}),
        ("build_request", {"action": "recheck-lecture", "lecture_id": "lec-1", "locale": "ar"}),
        ("build_request", {"action": "retry", "job_id": UUID, "locale": "en"}),
        ("question_draft", {"objective_ids": ["o1"], "settings": SETTINGS,
                            "plan": [{"objective_id": "o1", "kind": "choice", "difficulty": "easy"}],
                            "evidence_ids": ["ev-1"]}),
        ("tutor_answer", {"locale": "mixed", "question": "What is Bayes?", "strictness": "hints-only",
                          "course_ids": ["CET351"], "mastery_context": [{"objective_id": "o1", "band": "developing"}],
                          "preferences": {"presentation": "steps"}}),
        ("slide_ocr", {"material_version_id": "mv-1"}),
        ("material_import", {**UPLOAD, "revision_of": None, "source_key": None, "rights_reference": None}),
    ],
)
def test_valid_payloads_pass(kind, payload):
    schema.check_payload(kind, payload)


@pytest.mark.parametrize(
    "kind,payload",
    [
        ("prerequisite_extract", {**PREREQ, "learner_id": "x"}),  # no extra context, ever
        ("prerequisite_extract", {"lecture_source_key": "LECTURE-0123456789AB"}),
        ("build_request", {"action": "create", "lecture_id": "lec-1", "locale": "en"}),
        ("build_request", {"action": "retry", "job_id": "not-a-uuid", "locale": "en"}),
        ("question_draft", {"objective_ids": ["o1"], "settings": {**SETTINGS, "kinds": {**SETTINGS["kinds"], "open": 1}},
                            "plan": [{"objective_id": "o1", "kind": "choice", "difficulty": "easy"}],
                            "evidence_ids": []}),  # D18: open must be 0
        ("tutor_answer", {"locale": "en", "question": "x" * 2001, "strictness": "hints-only", "course_ids": ["C"],
                          "mastery_context": [], "preferences": {"presentation": "short"}}),
        ("slide_ocr", {"material_version_id": "mv-1", "pages": [1]}),  # D34: the engine picks the pages
        ("material_import", {**UPLOAD, "kind": "pdf"}),  # D34: kind is lecture|umbrella from the form
        ("material_import", {k: v for k, v in UPLOAD.items() if k != "kind"}),
    ],
)
def test_invalid_payloads_are_refused(kind, payload):
    with pytest.raises(schema.SchemaError):
        schema.check_payload(kind, payload)


def test_tutor_result_refusal_omits_answer():
    ok = {"answer": {"text": "t", "locale": "en"}, "citations": ["ev-1"], "refused": None, "tokens": 3}
    schema.check_result("tutor_answer", ok)
    schema.check_result("tutor_answer", {"citations": [], "refused": {"reason": "no_evidence"}, "tokens": 0})
    with pytest.raises(schema.SchemaError):
        schema.check_result("tutor_answer", {**ok, "refused": {"reason": "injection"}})


def test_tutor_teaching_payload_and_versioned_canvas_contract():
    payload = {
        "locale": "en", "question": "Teach this objective", "strictness": "hints-then-answer",
        "course_ids": ["CET351"], "mastery_context": [], "preferences": {"presentation": "short"},
        "teaching": True,
    }
    schema.check_payload("tutor_answer", payload)
    canvas = {
        "kind": "composable", "version": 2, "active": 0,
        "primitives": [{
            "id": "input", "title": "Input", "kind": "slider",
            "min": 0, "max": 10, "step": 2, "value": 4, "evidence_ids": ["ev-1"],
        }],
    }
    result = {
        "answer": {
            "text": "A cited explanation", "locale": "en",
            "teaching": {
                "strategy": "experiment", "next_action": "investigate",
                "informal_question": "What changes?", "response_interpretation": "not_assessed", "canvas": canvas,
            },
        },
        "citations": ["ev-1"], "refused": None, "tokens": 2,
    }
    schema.check_result("tutor_answer", result)
    for invalid_canvas in ({**canvas, "version": 1}, {**canvas, "script": "run()"}):
        with pytest.raises(schema.SchemaError):
            schema.check_result("tutor_answer", {
                **result, "answer": {
                    **result["answer"],
                    "teaching": {**result["answer"]["teaching"], "canvas": invalid_canvas},
                },
            })


def test_result_rejects_wrong_types_and_extra_keys():
    good = {"proposal_id": "p1", "quality": {"extracted": 2, "dropped": [{"reason": "uncited_concept"}]}, "tokens": 5}
    schema.check_result("prerequisite_extract", good)
    for bad in ({**good, "tokens": -1}, {**good, "tokens": 1.5}, {**good, "tokens": True}, {**good, "raw": "x"},
                {**good, "quality": {"extracted": 1}}):
        with pytest.raises(schema.SchemaError):
            schema.check_result("prerequisite_extract", bad)


def test_unknown_kind_is_refused():
    with pytest.raises(schema.SchemaError):
        schema.check_payload("tutor_memory", {})


def test_schema_files_are_plain_json():
    for path in schema.SCHEMA_DIR.glob("*.json"):
        assert isinstance(json.loads(path.read_text(encoding="utf-8")), dict)
