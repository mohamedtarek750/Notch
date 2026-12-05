"""Explicit learner decisions for fixture suggestions, separate from effectiveness history."""

from dataclasses import dataclass, replace
from enum import StrEnum

from apps.learning.effectiveness import EffectivenessProfile
from apps.learning.personalization import Presentation, SavedPreferences
from apps.learning.presentation_ranking import PRESENTATIONS


@dataclass(frozen=True)
class SuggestionPolicy:
    version: str = "development-preference-suggestion-v1"
    minimum_count: int = 4
    minimum_reliability: float = 0.75
    minimum_advantage: float = 0.25
    cooldown: int = 7
    deferral: int = 3

    def __post_init__(self):
        if (
            not self.version
            or any(
                type(value) is not int or value < 1
                for value in (self.minimum_count, self.cooldown, self.deferral)
            )
            or not 0 < self.minimum_reliability <= 1
            or not 0 < self.minimum_advantage <= 1
        ):
            raise ValueError("Invalid suggestion policy")


class Decision(StrEnum):
    ACCEPT = "accept"
    REJECT = "reject"
    DEFER = "defer"


@dataclass(frozen=True)
class Suggestion:
    saved_presentation: Presentation
    proposed_presentation: Presentation
    policy_version: str


@dataclass(frozen=True)
class SuggestionState:
    pending: Suggestion | None = None
    next_offer_day: int = 0


def propose(
    state: SuggestionState,
    preferences: SavedPreferences,
    profile: EffectivenessProfile,
    eligible: frozenset[Presentation],
    *,
    day: int,
    policy=SuggestionPolicy(),
) -> SuggestionState:
    saved = preferences.presentation
    proposal = None
    if saved in eligible:
        for level in (profile.concept, profile.course):
            eligible_estimates = {
                style: estimate
                for style, estimate in level.items()
                if style in eligible
                and estimate.sample >= policy.minimum_count
                and estimate.signal() is not None
                and estimate.reliability >= policy.minimum_reliability
            }
            if saved not in eligible_estimates or len(eligible_estimates) < 2:
                continue
            baseline = eligible_estimates[saved].effectiveness
            alternatives = [
                style
                for style in PRESENTATIONS
                if style != saved
                and style in eligible_estimates
                and eligible_estimates[style].effectiveness - baseline
                >= policy.minimum_advantage
            ]
            if alternatives:
                preferred = max(
                    alternatives,
                    key=lambda style: eligible_estimates[style].effectiveness,
                )
                proposal = Suggestion(saved, preferred, policy.version)
            break
    if state.pending:
        return state if state.pending == proposal else replace(state, pending=None)
    if proposal is None or day < state.next_offer_day:
        return state
    return SuggestionState(proposal, day + policy.cooldown)


def decide(
    state: SuggestionState,
    preferences: SavedPreferences,
    decision: Decision,
    *,
    day: int,
    policy=SuggestionPolicy(),
) -> tuple[SuggestionState, SavedPreferences]:
    offer = state.pending
    if (
        offer is None
        or offer.saved_presentation != preferences.presentation
        or offer.policy_version != policy.version
    ):
        raise ValueError("No current preference suggestion")
    if not isinstance(decision, Decision):
        raise ValueError("Unknown preference decision")
    if decision is Decision.ACCEPT:
        preferences = replace(preferences, presentation=offer.proposed_presentation)
    interval = policy.deferral if decision is Decision.DEFER else policy.cooldown
    return SuggestionState(next_offer_day=day + interval), preferences
