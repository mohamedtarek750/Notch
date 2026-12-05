"""Fixture-only activity transitions. The checkpoint adapter never submits practice evidence."""

from dataclasses import dataclass
from fractions import Fraction
from typing import Literal

from apps.learning.learning_content import (
    ApprovalPolicy,
    ContentScope,
    RecallPayload,
    StoredRevision,
    TextPayload,
    delivery_eligible,
)

Mode = Literal["guided", "exploratory", "challenge"]
MODES = ("guided", "exploratory", "challenge")
CHECKPOINT_OUTCOMES = (
    "correct_independent",
    "incorrect_independent",
    "assisted",
    "unavailable",
    "completed",
)
SNAPSHOT_VERSION = 1
MAX_ACTIONS = 100


@dataclass(frozen=True)
class Activity:
    record: StoredRevision
    scope: ContentScope
    mode: Mode

    def snapshot(self, actions: list) -> dict:
        revision = self.record.revision
        return {
            "version": SNAPSHOT_VERSION,
            "instance": str(self.scope.context.session_id),
            "revision": revision.revision_id,
            "release": revision.objective.release_id,
            "template": revision.template_id,
            "templateVersion": revision.template_version,
            "mode": self.mode,
            "actions": actions,
        }

    def run(self, snapshot: object = None, action: object = None) -> dict:
        if not delivery_eligible(self.record, self.scope, ApprovalPolicy()):
            raise ValueError("Content is unavailable or revoked.")
        payload = self.record.revision.payload
        if self.mode not in (
            MODES if isinstance(payload, RecallPayload) else ("guided",)
        ):
            raise ValueError("Unsupported activity mode.")
        if snapshot is None:
            actions = []
        elif (
            isinstance(snapshot, dict)
            and isinstance(snapshot.get("actions"), list)
            and type(snapshot.get("version")) is int
            and type(snapshot.get("templateVersion")) is int
            and snapshot == self.snapshot(snapshot["actions"])
        ):
            actions = list(snapshot["actions"])
        else:
            raise ValueError("Snapshot is incompatible with this activity.")
        if action == {"type": "reset"}:
            self._replay(actions)
            actions = []
        elif action is not None:
            actions.append(action)
        state = self._replay(actions)
        event = (
            {
                "reset": "reset",
                "complete": "completed",
            }.get(action.get("type"), "progressed")
            if isinstance(action, dict)
            else ("resumed" if snapshot is not None else "started")
        )
        return {**state, "snapshot": self.snapshot(actions), "event": event}

    def _replay(self, actions: list) -> dict:
        if len(actions) > MAX_ACTIONS:
            raise ValueError("Activity history limit reached. Reset to continue.")
        payload = self.record.revision.payload
        counts = payload.configuration() if isinstance(payload, RecallPayload) else None
        steps = len(payload.sections) if isinstance(payload, TextPayload) else 1
        shown, completed, adjusted, prediction = 1, False, False, None
        for action in actions:
            if completed or not isinstance(action, dict):
                raise ValueError("Action is unavailable in this state.")
            kind = action.get("type")
            if (
                kind == "adjust"
                and counts is not None
                and action.keys() == {"type", "cell", "value"}
            ):
                cell, value = action["cell"], action["value"]
                if (
                    not isinstance(cell, str)
                    or cell not in counts
                    or type(value) is not int
                    or not 0 <= value <= 1000
                ):
                    raise ValueError("Enter a whole number from 0 to 1000.")
                adjusted |= counts[cell] != value
                counts[cell] = value
                prediction = None
            elif (
                kind == "predict"
                and counts is not None
                and self.mode == "challenge"
                and action.keys() == {"type", "answer"}
            ):
                answer = action["answer"]
                if answer == "undefined":
                    prediction = answer
                elif (
                    isinstance(answer, list)
                    and len(answer) == 2
                    and all(
                        type(value) is int and 0 <= value <= 2000 for value in answer
                    )
                    and answer[1]
                ):
                    prediction = Fraction(*answer)
                else:
                    raise ValueError("Enter a valid fraction or choose undefined.")
            elif action == {"type": "advance"} and counts is None and shown < steps:
                shown += 1
            elif action == {"type": "complete"} and (
                (counts is None and shown == steps)
                or (
                    counts is not None
                    and (
                        prediction is not None if self.mode == "challenge" else adjusted
                    )
                )
            ):
                completed = True
            else:
                raise ValueError("Action is unavailable in this state.")
        feedback = ""
        recall = None
        visible = counts is not None and (
            self.mode != "challenge" or prediction is not None
        )
        if visible:
            result = RecallPayload(**counts).recall
            recall = (
                [result.numerator, result.denominator] if result is not None else None
            )
            feedback = (
                f"Divide {counts['tp']} detected positives by {counts['tp'] + counts['fn']} actual positives."
                if result is not None
                else "Recall is undefined because there are no actual positives."
            )
            if prediction is not None:
                correct = prediction == ("undefined" if result is None else result)
                feedback = (
                    "Prediction matches. " if correct else "Review your prediction. "
                ) + feedback
        elif counts is None and self.record.revision.kind == "guided_exercise":
            feedback = (
                "Use this instruction before revealing the next step."
                if shown < steps
                else "You have reached the final instruction."
            )
        return {
            "counts": counts,
            "recall": recall,
            "visible": visible,
            "feedback": feedback,
            "shown": shown,
            "completed": completed,
            "canComplete": not completed
            and (
                shown == steps
                if counts is None
                else prediction is not None
                if self.mode == "challenge"
                else adjusted
            ),
        }


def mock_checkpoint(outcome: str) -> dict:
    if outcome not in CHECKPOINT_OUTCOMES:
        raise ValueError("Unsupported synthetic checkpoint outcome.")
    return {"fixtureOnly": True, "outcome": outcome}
