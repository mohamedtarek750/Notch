"""Controlled Phase 6 samples. Positions are synthetic order, with no time or duration data."""

from dataclasses import dataclass, replace
from uuid import UUID

from apps.learning.effectiveness import (
    AcademicOutcome,
    Engagement,
    EngagementObservation,
    Evidence,
    Exposure,
    SubjectiveFeedback,
    build_effectiveness_profile,
    evaluate,
)
from apps.learning.learning_blocks import BlockKind
from apps.learning.personalization import ObjectiveRef, Presentation
from apps.learning.presentation_ranking import BlockReference

GROUP = "fixture-recall-independent-v1"
REFERENCES: dict[Presentation, BlockReference] = {
    "short": BlockReference("lab-explanation-v1", BlockKind.EXPLANATION, 1),
    "steps": BlockReference("lab-visual-v1", BlockKind.VISUAL_EXPLANATION, 1),
    "example": BlockReference("lab-example-v1", BlockKind.WORKED_EXAMPLE, 1),
}
SCENARIOS = {
    "profile": "Profile history",
    "assisted_repeated": "Assisted and repeated families",
    "ambiguous": "Multiple intervening presentations",
    "incomparable": "Incomparable academic difficulty",
    "revoked": "Revoked worked example",
    "stale": "Stale release",
}


@dataclass
class FixtureHistory:
    learner: UUID
    objective: ObjectiveRef
    exposures: list[Exposure]
    outcomes: list[AcademicOutcome]
    authorized: dict[ObjectiveRef, frozenset[BlockReference]]

    def result(self):
        engagement = [
            EngagementObservation(
                f"observation:{row.exposure_id}", row.exposure_id, Engagement.COMPLETED
            )
            for row in self.exposures[:1]
        ]
        subjective = [
            SubjectiveFeedback(f"feedback:{row.exposure_id}", row.exposure_id, "useful")
            for row in self.exposures[:1]
        ]
        evaluation = evaluate(
            self.exposures,
            self.outcomes,
            learner=self.learner,
            authorized=self.authorized,
            engagement=engagement,
            subjective=subjective,
        )
        return evaluation, build_effectiveness_profile(
            evaluation,
            objective=self.objective,
            comparison_group=GROUP,
            relevant_global_courses=frozenset({self.objective.course_id}),
        )


def fixture_history(
    profile: int, objective: ObjectiveRef, scenario="profile"
) -> FixtureHistory:
    if type(profile) is not int or not 0 <= profile < 6 or scenario not in SCENARIOS:
        raise ValueError("Unknown synthetic effectiveness fixture")
    learner = UUID(int=profile + 1)
    authorized = {objective: frozenset(REFERENCES.values())}
    history = FixtureHistory(learner, objective, [], [], authorized)
    if (
        objective.objective_id != "recall.calculate"
        or objective.release_id != "lab-release-v1"
    ):
        return history
    sibling = replace(objective, objective_id="recall-interpretation.fixture")
    authorized[sibling] = authorized[objective]

    def add(
        style: Presentation,
        results,
        *,
        target=objective,
        evidence=Evidence.INDEPENDENT,
        group=GROUP,
    ):
        for correct in results:
            number = len(history.outcomes) + 1
            session = UUID(int=600 + number)
            history.exposures.append(
                Exposure(
                    f"exposure-{number}",
                    learner,
                    session,
                    target,
                    "recall" if target == objective else "interpretation",
                    1,
                    REFERENCES[style],
                    style,
                    GROUP,
                    number * 10,
                )
            )
            history.outcomes.append(
                AcademicOutcome(
                    f"outcome-{number}",
                    f"fixture-delivery-{number}",
                    learner,
                    session,
                    target,
                    f"family-{number}",
                    number * 10 + 2,
                    evidence,
                    correct,
                    group,
                )
            )

    if scenario in ("profile", "revoked"):
        if profile in (0, 4):
            add("steps", [True, False, True, True])
        elif profile == 1:
            add("example", [True])
        elif profile == 2:
            add("short", [True, True, False, True], target=sibling)
        elif profile == 5 or scenario == "revoked":
            add("short", [False] * 4)
            add("example", [True] * 4)
    elif scenario == "assisted_repeated":
        add("example", [True, False], evidence=Evidence.ASSISTED)
        add("example", [True, False], evidence=Evidence.REPEATED_FAMILY)
    elif scenario == "ambiguous":
        add("example", [True])
        first = history.exposures[0]
        history.exposures.append(
            replace(
                first,
                exposure_id="intervening",
                block=REFERENCES["steps"],
                presentation="steps",
                position=first.position + 1,
            )
        )
    elif scenario == "incomparable":
        add("example", [True], group="different-difficulty")
    elif scenario == "stale":
        add(
            "example",
            [True],
            target=replace(objective, release_id="retired-fixture-release"),
        )
    if scenario == "revoked":
        authorized[objective] -= {REFERENCES["example"]}
    return history
