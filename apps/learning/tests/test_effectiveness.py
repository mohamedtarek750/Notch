from dataclasses import replace
from uuid import UUID

import pytest

from apps.accounts.models import Preference
from apps.learning.effectiveness import (
    Attribution,
    build_effectiveness_profile,
    estimate,
)
from apps.learning.models import Delivery, InteractionEvent, MasterySnapshot
from apps.learning.personalization import SavedPreferences
from apps.learning.preference_evolution import (
    Decision,
    SuggestionState,
    decide,
    propose,
)
from apps.learning.presentation_ranking import SignalScope, resolve_profile
from scripts.activity_lab import OBJECTIVE, catalog
from scripts.effectiveness_fixtures import GROUP, fixture_history
from scripts.effectiveness_lab import EffectivenessStore


@pytest.mark.parametrize(
    ("profile", "style", "sample", "value", "reliability"),
    [(1, "example", 1, None, 0.25), (0, "steps", 4, 0.75, 1), (5, "short", 4, 0, 1)],
)
def test_estimator_preserves_sparse_unknown_and_scores_independent_outcomes(
    profile, style, sample, value, reliability
):
    _, estimates = fixture_history(profile, OBJECTIVE).result()
    entry = estimates.concept[style]
    assert (entry.sample, entry.effectiveness, entry.reliability) == (
        sample,
        value,
        reliability,
    )
    assert entry.policy_version == "development-effectiveness-v1"
    empty = estimate(())
    assert empty.effectiveness is None and empty.reliability is None


@pytest.mark.parametrize(
    ("scenario", "statuses"),
    [
        ("assisted_repeated", {Attribution.ASSISTED, Attribution.REPEATED_FAMILY}),
        ("ambiguous", {Attribution.AMBIGUOUS}),
        ("incomparable", {Attribution.INCOMPARABLE}),
        ("stale", {Attribution.STALE_RELEASE}),
    ],
)
def test_exclusions_cannot_generate_effectiveness(scenario, statuses):
    evaluation, profile = fixture_history(5, OBJECTIVE, scenario).result()
    assert {row.status for row in evaluation.academic} == statuses
    assert not profile.concept
    if scenario == "ambiguous":
        assert len(evaluation.academic[0].exposures) == 2
        assert evaluation.engagement and evaluation.subjective


def test_retries_family_repeats_and_credited_exposure_are_bounded():
    history = fixture_history(5, OBJECTIVE)
    a, b, c, *_ = history.outcomes
    history.outcomes = [
        a,
        a,
        replace(a, outcome_id="retry"),
        replace(b, family=a.family),
        replace(c, session=a.session),
    ]
    result, _ = history.result()
    assert [row.status for row in result.academic] == [
        Attribution.ASSOCIATED,
        Attribution.REPEATED_FAMILY,
        Attribution.ALREADY_ASSOCIATED,
    ]
    history.outcomes.append(replace(a, outcome_id="conflict", correct=True))
    with pytest.raises(ValueError, match="one delivery"):
        history.result()


def test_learner_objective_and_temporal_isolation():
    history = fixture_history(1, OBJECTIVE)
    exposure = history.exposures[0]
    history.exposures = [
        replace(exposure, position=100),
        replace(exposure, exposure_id="foreign", learner=UUID(int=99)),
        replace(
            exposure,
            exposure_id="unrelated",
            objective=replace(OBJECTIVE, objective_id="other"),
        ),
    ]
    history.outcomes.append(
        replace(history.outcomes[0], outcome_id="foreign", learner=UUID(int=99))
    )
    result, _ = history.result()
    assert [row.status for row in result.academic] == [Attribution.NO_PRIOR_EXPOSURE]
    assert not result.academic[0].exposures


def test_missing_and_assisted_exposure_are_distinct_from_incorrect():
    history = fixture_history(1, OBJECTIVE)
    original = history.outcomes[0]
    history.outcomes = [replace(original, correct=None)]
    assert history.result()[0].academic[0].status is Attribution.MISSING
    history.outcomes = [original]
    history.exposures = [replace(history.exposures[0], instructional_assistance=True)]
    assert history.result()[0].academic[0].status is Attribution.ASSISTED


def test_scope_fallback_uses_phase_two_resolver_and_explicit_cross_course_relevance():
    context = catalog(2, "ready")[0].context
    evaluation, profile = fixture_history(2, OBJECTIVE).result()
    resolved = resolve_profile(context, profile.ranking_signals(OBJECTIVE, "recall"))
    assert resolved.effectiveness["short"].scope is SignalScope.COURSE
    other = replace(OBJECTIVE, course_id="other-course")
    other_context = replace(context, objective=other)
    unrelated = build_effectiveness_profile(
        evaluation, objective=other, comparison_group=GROUP
    )
    assert not resolve_profile(
        other_context, unrelated.ranking_signals(other, "recall")
    ).effectiveness
    allowed = build_effectiveness_profile(
        evaluation,
        objective=other,
        comparison_group=GROUP,
        relevant_global_courses=frozenset({OBJECTIVE.course_id}),
    )
    assert (
        resolve_profile(other_context, allowed.ranking_signals(other, "recall"))
        .effectiveness["short"]
        .scope
        is SignalScope.GLOBAL
    )


def test_future_rankings_use_evidence_but_cannot_prefer_revoked_candidates():
    store = EffectivenessStore()
    view = store.handle({"operation": "start", "profile": 5, "scenario": "profile"})
    assert view["before"][0]["kind"] == "explanation"
    assert view["after"][0]["kind"] == "worked_example"
    assert view["plan"][-1] == "practice_checkpoint"
    assert view["resolved"]["example"] == "concept"
    revoked = store.handle({"operation": "start", "profile": 5, "scenario": "revoked"})
    assert "worked_example" not in [row["kind"] for row in revoked["after"]]
    assert any(row["status"] == "revoked" for row in revoked["associations"])
    assert "example" not in revoked["estimates"]["concept"]
    assert revoked["suggestion"] is None
    fresh = replace(OBJECTIVE, release_id="lab-release-v2")
    assert fixture_history(5, fresh).result()[1].concept == {}


@pytest.mark.parametrize(
    ("decision", "presentation", "next_day"),
    [
        (Decision.ACCEPT, "example", 7),
        (Decision.REJECT, "short", 7),
        (Decision.DEFER, "short", 3),
    ],
)
def test_suggestion_requires_explicit_action_and_retains_history(
    decision, presentation, next_day
):
    _, estimates = fixture_history(5, OBJECTIVE).result()
    saved = SavedPreferences(presentation="short")
    eligible = frozenset({"short", "example"})
    offer = propose(SuggestionState(), saved, estimates, eligible, day=0)
    assert offer.pending.proposed_presentation == "example"
    assert saved.presentation == "short"
    state, current = decide(offer, saved, decision, day=0)
    assert current.presentation == presentation and state.next_offer_day == next_day
    assert (
        propose(state, current, estimates, eligible, day=next_day - 1).pending is None
    )
    assert estimates.concept["example"].sample == 4
    if decision is not Decision.ACCEPT:
        assert (
            propose(state, current, estimates, eligible, day=next_day).pending
            is not None
        )


def test_sparse_and_ambiguous_data_never_suggest_and_temporary_is_isolated():
    for profile, scenario in [(1, "profile"), (5, "ambiguous")]:
        _, estimates = fixture_history(profile, OBJECTIVE, scenario).result()
        assert (
            propose(
                SuggestionState(),
                SavedPreferences(presentation="short"),
                estimates,
                frozenset({"short", "example"}),
                day=0,
            ).pending
            is None
        )
    context = catalog(5, "ready", temporary="short")[0].context
    _, estimates = fixture_history(5, OBJECTIVE).result()
    profile = resolve_profile(context, estimates.ranking_signals(OBJECTIVE, "recall"))
    assert profile.temporary == profile.explicit == "short"
    assert profile.effectiveness["example"].signal.suitability == 1


@pytest.mark.django_db
def test_fixture_decisions_do_not_write_telemetry_preferences_or_academic_records():
    models = (Delivery, InteractionEvent, MasterySnapshot, Preference)
    before = [model.objects.count() for model in models]
    store = EffectivenessStore()
    view = store.handle({"operation": "start", "profile": 5, "scenario": "profile"})
    view = store.handle(
        {"operation": "decision", "token": view["token"], "decision": "accept"}
    )
    assert view["fixtureOnly"] and view["saved"] == "example"
    assert [model.objects.count() for model in models] == before
