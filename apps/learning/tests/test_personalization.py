import json
from dataclasses import replace
from fractions import Fraction
from pathlib import Path
from uuid import uuid4

import pytest
from django.contrib.auth.models import AnonymousUser
from django.db.models import QuerySet
from django.http import Http404
from django.utils import timezone

from apps.accounts.models import ConsentRecord, Learner, Preference
from apps.core.middleware import tenant_context
from apps.learning.learning_blocks import (
    BLOCK_REGISTRY,
    BlockKind,
    calculate_recall,
)
from apps.learning.models import InteractionEvent, LearningSession, MasterySnapshot
from apps.learning.personalization import (
    Approval,
    ContentCandidate,
    EligibilityReason,
    ObjectiveRef,
    build_context,
    evaluate_live_candidate,
)
from apps.learning.tests.test_learning_page import (
    COURSE,
    TARGET,
    engine_rows,
    history,
    learner_of,
)
from apps.learning.tests.test_learning_page import student as student
from apps.reference.models import (
    RefCourseAccess,
    RefEvidenceChunk,
    RefExamSession,
    RefMaterialVersion,
)
from apps.reference.records import RecordRepository


@pytest.fixture
def candidate():
    return ContentCandidate(
        ObjectiveRef(COURSE, "release:12", TARGET),
        BlockKind.EXPLANATION,
        1,
        {"explanation_ref": "variant:1"},
        Approval.APPROVED,
        frozenset({"e2"}),
        fixture_only=False,
    )


def evaluate(student, candidate, **options):
    return evaluate_live_candidate(
        learner_of(student).account,
        options.pop("course_id", COURSE),
        options.pop("objective_id", TARGET),
        candidate,
        **{"allowed_kinds": frozenset(BlockKind), **options},
    ).reason


@pytest.mark.django_db
def test_context_uses_existing_session_preferences_and_knowledge(student):
    learner = learner_of(student)
    session = LearningSession.objects.create(learner=learner, course_id=COURSE)
    saved = Preference.objects.create(
        account=learner.account, presentation="steps", lesson_language="ar",
        onboarding_draft={"learning_goals": ["deep_understanding"], "session_duration": "30_60"},
    )
    history(student, T="11")
    before = (
        InteractionEvent.objects.count(),
        MasterySnapshot.objects.count(),
        LearningSession.objects.count(),
    )

    context = build_context(
        learner.account,
        COURSE,
        TARGET,
        session_id=session.id,
        temporary_presentation="example",
    )
    assert context.learner_id == learner.pk
    assert context.session_id == session.id
    assert context.objective == ObjectiveRef(COURSE, "release:12", TARGET)
    assert context.knowledge.concept_id == "T"
    assert context.knowledge.independent_families == 2
    assert context.knowledge.mastery_estimate is not None
    assert context.knowledge.recommended_action == "collect_evidence"
    assert context.preferences.presentation == "steps"
    assert context.preferences.lesson_language == "ar"
    # The saved answers plus the two answers projected from the legacy lesson_language/presentation.
    assert context.preferences.onboarding == {
        "learning_language": "arabic_technical", "presentations": ["step_by_step"],
        "learning_goals": ["deep_understanding"], "session_duration": "30_60",
    }
    assert context.temporary_presentation == "example"
    assert context.effectiveness is None
    saved.refresh_from_db()
    assert saved.presentation == "steps"
    assert before == (
        InteractionEvent.objects.count(),
        MasterySnapshot.objects.count(),
        LearningSession.objects.count(),
    )


@pytest.mark.django_db
def test_context_preserves_unknowns_and_rejects_unowned_session(student):
    account = learner_of(student).account
    context = build_context(account, COURSE, TARGET)
    assert context.knowledge.evidence_band == "not_assessed"
    assert context.knowledge.mastery_estimate is None
    assert context.effectiveness is None
    assert context.preferences.presentation is None
    assert context.session_id is None
    with pytest.raises(Http404):
        build_context(account, COURSE, TARGET, session_id=uuid4())
    assert not LearningSession.objects.filter(learner=learner_of(student)).exists()


@pytest.mark.django_db
def test_eligibility_denies_enrolled_course_without_publication(
    student, candidate, settings
):
    account = learner_of(student).account
    course_id = "unpublished-course"
    with tenant_context():
        RecordRepository().create_course(
            course_id,
            {"code": course_id, "title": {"en": "Draft course", "ar": "Draft course"}},
        )
        RefCourseAccess.objects.create(
            tenant_id=settings.NOTCH_TENANT_ID,
            user_id=account.ref_user_id,
            course_id=course_id,
            access_role="student",
            active=True,
        )
    Learner.objects.create(account=account, course_id=course_id)
    assert (
        evaluate(student, candidate, course_id=course_id)
        == EligibilityReason.RELEASE_UNAVAILABLE
    )


@pytest.mark.django_db
def test_eligibility_requires_authenticated_enrollment_and_current_release(
    student, candidate
):
    reason = EligibilityReason
    assert (
        evaluate_live_candidate(
            AnonymousUser(),
            COURSE,
            TARGET,
            candidate,
            allowed_kinds=frozenset(BlockKind),
        ).reason
        == reason.SCOPE_UNAVAILABLE
    )
    assert (
        evaluate(student, candidate, course_id="another-course")
        == reason.SCOPE_UNAVAILABLE
    )
    assert (
        evaluate(student, candidate, objective_id="unreleased")
        == reason.SCOPE_UNAVAILABLE
    )
    assert (
        evaluate(
            student,
            replace(
                candidate, objective=replace(candidate.objective, release_id="old")
            ),
        )
        == reason.OBJECTIVE_MISMATCH
    )
    with tenant_context():
        RefCourseAccess.objects.filter(
            user_id=learner_of(student).account.ref_user_id, course_id=COURSE
        ).update(
            active=False,
        )
    assert evaluate(student, candidate) == reason.SCOPE_UNAVAILABLE


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("changes", "reason"),
    [
        ({"approval": Approval.PENDING}, EligibilityReason.NOT_APPROVED),
        ({"approval": Approval.REJECTED}, EligibilityReason.NOT_APPROVED),
        ({"version": 2}, EligibilityReason.TEMPLATE_UNSUPPORTED),
        ({"version": True}, EligibilityReason.TEMPLATE_UNSUPPORTED),
        (
            {"configuration": {"explanation_ref": "bad", "html": "<script/>"}},
            EligibilityReason.INVALID_CONFIGURATION,
        ),
        ({"fixture_only": True}, EligibilityReason.FIXTURE_ONLY),
        ({"evidence_ids": frozenset({"e1"})}, EligibilityReason.SOURCE_UNAVAILABLE),
    ],
)
def test_eligibility_fails_closed(student, candidate, changes, reason):
    assert evaluate(student, replace(candidate, **changes)) == reason


@pytest.mark.django_db
def test_eligibility_checks_current_rights_and_consent(student, candidate, settings):
    engine_rows(
        (
            RefMaterialVersion,
            {
                "id": "version",
                "course_id": COURSE,
                "source_key": "lecture",
                "title": "Lecture",
                "role": "instructor",
                "hash": "hash",
                "created_at": timezone.now(),
                "status": "published",
                "rights": {"displayExcerpt": True, "sendToModel": False},
            },
        ),
        (
            RefEvidenceChunk,
            {
                "id": "e2",
                "version_id": "version",
                "course_id": COURSE,
                "text_content": "fixture",
                "status": "approved",
            },
        ),
    )
    reason = EligibilityReason
    assert evaluate(student, candidate) == reason.RENDERER_UNAVAILABLE
    assert (
        evaluate(student, candidate, allowed_kinds=frozenset())
        == reason.ACADEMIC_CONSTRAINT
    )
    model_candidate = replace(candidate, requires_model=True)
    assert evaluate(student, model_candidate) == reason.SOURCE_UNAVAILABLE
    ConsentRecord.objects.filter(learner=learner_of(student)).update(
        form_version="outdated"
    )
    assert evaluate(student, model_candidate) == reason.CONSENT_REQUIRED
    with tenant_context():
        QuerySet(RefMaterialVersion).filter(
            tenant_id=settings.NOTCH_TENANT_ID, id="version"
        ).update(
            rights={"displayExcerpt": False, "sendToModel": True},
        )
    assert evaluate(student, candidate) == reason.SOURCE_UNAVAILABLE


@pytest.mark.django_db
def test_eligibility_blocks_protected_exam(student, candidate):
    engine_rows(
        (
            RefExamSession,
            {
                "id": "protected-exam",
                "user_id": learner_of(student).account.ref_user_id,
                "course_id": COURSE,
            },
        )
    )
    assert evaluate(student, candidate) == EligibilityReason.PROTECTED_EXAM


def test_recall_fixture_is_bounded_and_calculation_is_exact():
    path = (
        Path(__file__).resolve().parents[3]
        / "tests/fixtures/personalization-recall-v1.json"
    )
    fixture = json.loads(path.read_text(encoding="utf-8"))
    definition = BLOCK_REGISTRY[fixture["template"], fixture["template_version"]]
    assert fixture["fixture_only"] is True
    assert (fixture["course_id"], fixture["objective_id"]) == (
        "CET351",
        "recall.calculate",
    )
    assert fixture["evidence_policy"] == "exploration_only"
    assert not definition.renderer_available
    assert calculate_recall(fixture["configuration"]) == Fraction(3, 5)
    assert calculate_recall({**fixture["configuration"], "tp": 0, "fn": 0}) is None


@pytest.mark.parametrize("invalid_count", [-1, 1001, True, 1.5, "1"])
def test_recall_rejects_invalid_counts(invalid_count):
    with pytest.raises(ValueError, match="Invalid confusion-matrix"):
        calculate_recall({"tp": invalid_count, "fp": 0, "fn": 1, "tn": 0})
