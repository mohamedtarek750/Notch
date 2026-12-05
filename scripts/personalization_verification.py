"""Exercise the actual fixture workspace, checkpoint and Phase 6 association together."""

from dataclasses import dataclass
from uuid import UUID

from apps.learning.effectiveness import AcademicOutcome, Evidence, Exposure
from apps.learning.presentation_ranking import ProfileSignals
from scripts.activity_lab import CHECKPOINT, OBJECTIVE, catalog
from scripts.effectiveness_fixtures import GROUP, FixtureHistory
from scripts.personalized_workspace import CHOICES, Workspace

APPLICATIONS = frozenset({"lab-exercise-v1", "lab-recall-v1"})


@dataclass
class VerificationWorkspace(Workspace):
    excluded: frozenset[str] = frozenset()

    def projection(self, library=None):
        return catalog(
            self.profile,
            self.scenario,
            objective=self.plan.objective,
            temporary=CHOICES[self.choice][0],
            target=self.choice_target,
            changed=self.changed,
            library=library,
            session_ref=self.plan.session_id,
            excluded_revisions=self.excluded,
            profile_signals=ProfileSignals(),
        )


def run_connected_fixture(profile: int) -> FixtureHistory:
    """Use one multi-block journey and eight controlled, single-exposure checkpoints."""
    initial = catalog(profile, "ready", profile_signals=ProfileSignals())
    history = FixtureHistory(
        initial[0].context.learner_id,
        OBJECTIVE,
        [],
        [],
        {OBJECTIVE: frozenset(row.reference for row in initial[2].blocks)},
    )

    def run(number: int, choice: str, checkpoint: str, *, controlled: bool):
        session = UUID(int=8300 + number)
        excluded = APPLICATIONS if controlled else frozenset()
        _, _, _, plan = catalog(
            profile,
            "ready",
            session_ref=session,
            excluded_revisions=excluded,
            profile_signals=ProfileSignals(),
        )
        workspace = VerificationWorkspace(profile, plan, excluded=excluded)
        workspace.apply({"operation": "presentation", "choice": choice})
        position = number * 10
        while (
            workspace.plan.active
            and workspace.plan.active.content_revision != CHECKPOINT
        ):
            reference = workspace.plan.active
            projected = workspace.view("verification")
            activity = projected["activity"]
            if activity["counts"] is not None:
                workspace.apply(
                    {
                        "operation": "activity",
                        "action": {"type": "adjust", "cell": "tp", "value": 7},
                    }
                )
                activity = workspace.view("verification")["activity"]
                if activity["recall"] != [7, 11] or not activity["feedback"]:
                    raise AssertionError(
                        "Interactive fixture did not return exact recall feedback"
                    )
            else:
                # v1 text fixtures have at most eight steps. Fail closed if readiness never arrives.
                for _ in range(8):
                    if activity["canComplete"]:
                        break
                    workspace.apply(
                        {"operation": "activity", "action": {"type": "advance"}}
                    )
                    activity = workspace.view("verification")["activity"]
            workspace.apply({"operation": "activity", "action": {"type": "complete"}})
            if not workspace.view("verification")["activity"]["completed"]:
                raise AssertionError("Fixture activity did not complete")
            ranked = next(
                row
                for row in workspace.projection()[2].blocks
                if row.reference == reference
            )
            if ranked.presentation is None:
                raise AssertionError("Fixture block has no attributable presentation")
            position += 1
            history.exposures.append(
                Exposure(
                    f"journey-{number}-{position}",
                    history.learner,
                    session,
                    workspace.plan.objective,
                    "recall",
                    workspace.plan.revision,
                    reference,
                    ranked.presentation,
                    GROUP,
                    position,
                )
            )
            workspace.apply({"operation": "continue"})
        if (
            workspace.plan.active is None
            or workspace.plan.active.content_revision != CHECKPOINT
        ):
            raise AssertionError("Required checkpoint was bypassed")
        workspace.apply({"operation": "checkpoint", "outcome": checkpoint})
        # The fixture checkpoint adapter is the source of the reported outcome.
        result = workspace.view("verification")["checkpointOutcome"]
        if result not in ("correct_independent", "incorrect_independent"):
            raise AssertionError(
                "Fixture did not return an independent checkpoint result"
            )
        history.outcomes.append(
            AcademicOutcome(
                f"journey-outcome-{number}",
                f"journey-delivery-{number}",
                history.learner,
                session,
                workspace.plan.objective,
                f"journey-family-{number}",
                position + 1,
                Evidence.INDEPENDENT,
                result == "correct_independent",
                GROUP,
            )
        )

    run(1, "interactive", "correct_independent", controlled=False)
    for number in range(2, 6):
        run(number, "simple", "incorrect_independent", controlled=True)
    for number in range(6, 10):
        run(number, "example", "correct_independent", controlled=True)
    return history
