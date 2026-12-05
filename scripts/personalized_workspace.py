"""Person 2's synthetic workspace state, isolated from production routes and databases."""

from dataclasses import dataclass, field, replace
from uuid import uuid4

from apps.learning.activity_runtime import Activity, mock_checkpoint
from apps.learning.content_generation import (
    ContentRequest,
    DeterministicRecallGenerator,
    FixtureContentService,
)
from apps.learning.learning_blocks import BlockKind
from apps.learning.learning_content import (
    Consent,
    InMemoryContentRepository,
    Level,
    PresentationSpec,
    Strategy,
)
from apps.learning.learning_journey import compose_fixture_journey
from apps.learning.learning_sequence import (
    EventTrigger,
    LearningPlan,
    ReplanEvent,
    record_block_completion,
    replan_fixture_experience,
)
from apps.learning.personalization import Presentation
from apps.learning.presentation_ranking import BlockReference
from scripts.activity_lab import (
    CHECKPOINT,
    OBJECTIVE,
    POLICY,
    SOURCE,
    catalog,
    catalog_data,
)

VERSION = 1
PREREQUISITE = replace(OBJECTIVE, objective_id="actual-positives.identify")
PREDICTED_POSITIVES = replace(OBJECTIVE, objective_id="predicted-positives.identify")
PRECISION = replace(OBJECTIVE, objective_id="precision.calculate")
# These controls map to the existing presentation and content-strategy identifiers.
CHOICES = {
    "automatic": (None, None),
    "simple": ("short", "lab-explanation-v1"),
    "detailed": ("detailed", "lab-explanation-v1"),
    "steps": ("steps", "lab-visual-v1"),
    "visual": ("steps", "lab-visual-v1"),
    "example": ("example", "lab-example-v1"),
    "interactive": ("example", "lab-recall-v1"),
}
ALTERNATIVES = {
    "simple": Strategy.DIRECT,
    "steps": Strategy.STEPS,
    "visual": Strategy.VISUAL,
    "example": Strategy.WORKED_EXAMPLE,
    "interactive": Strategy.RECALL,
}


@dataclass
class Workspace:
    profile: int
    plan: LearningPlan
    scenario: str = "ready"
    choice: str = "automatic"
    choice_scope: str = "explanation"
    choice_target: str | None = None
    changed: bool = False
    notice: str = ""
    pending: str | None = None
    checkpoint: str | None = None
    saved_plan: LearningPlan | None = None
    saved_choice: tuple[str, str | None] | None = None
    saved_checkpoint: str | None = None
    activity_states: dict = field(default_factory=dict)
    modes: dict = field(default_factory=dict)

    @property
    def revision(self):
        return self.plan.revision

    def projection(self, library=None):
        temporary: Presentation | None = CHOICES[self.choice][0]
        return catalog(
            self.profile,
            self.scenario,
            objective=self.plan.objective,
            temporary=temporary,
            target=self.choice_target,
            changed=self.changed,
            library=library,
        )

    def replan(self, trigger, *, replace_active=False):
        _, _, ranking, _ = self.projection()
        event = ReplanEvent(
            uuid4().hex,
            self.plan.experience_id,
            self.plan.revision,
            trigger,
            replace_active,
        )
        self.plan = replan_fixture_experience(self.plan, event, ranking).plan
        self.remove_invalid_states()

    def remove_invalid_states(self):
        _, eligible, _, _ = self.projection()
        retired = {ref.content_revision for ref in self.plan.invalidated}
        self.activity_states = {
            key: value
            for key, value in self.activity_states.items()
            if key[0] != self.plan.objective
            or (key[1] in eligible and key[1] not in retired)
        }

    def runtime(self, revision):
        scope, eligible, _, _ = self.projection()
        if revision not in eligible:
            raise ValueError("This activity is no longer available.")
        key = self.plan.objective, revision
        mode = self.modes.get(key, "guided")
        return Activity(eligible[revision], scope, mode), key + (mode,)

    def view(self, token, review=None):
        projection = self.projection()
        scope, eligible, ranking, _ = projection
        kinds = {row.revision.kind for row in eligible.values()}
        available_choices = ["automatic"]
        for name, kind in (
            ("simple", BlockKind.EXPLANATION),
            ("detailed", BlockKind.EXPLANATION),
            ("steps", BlockKind.VISUAL_EXPLANATION),
            ("visual", BlockKind.VISUAL_EXPLANATION),
            ("example", BlockKind.WORKED_EXAMPLE),
            ("interactive", BlockKind.SIMULATION),
        ):
            if kind in kinds:
                available_choices.append(name)
        eligible_refs = {block.reference for block in ranking.blocks}
        if any(block.reference not in eligible_refs for block in self.plan.blocks):
            self.replan(EventTrigger.AUTHORIZATION_CHANGED)
            projection = self.projection()
        active = self.plan.active.content_revision if self.plan.active else None
        if review is not None and review not in [
            item.reference.content_revision
            for item in self.plan.blocks
            if item.completed
        ]:
            raise ValueError("Only completed blocks can be reviewed.")
        displayed = review or active
        data = catalog_data(projection, self.scenario)
        block = next(
            (block for block in data["blocks"] if block["id"] == displayed), None
        )
        state = None
        mode = "guided"
        if block and displayed != CHECKPOINT:
            runtime, key = self.runtime(displayed)
            state = runtime.run(self.activity_states.get(key))
            mode = runtime.mode
        return {
            "version": VERSION,
            "token": token,
            "fixtureOnly": True,
            "profiles": data["profiles"],
            "profile": self.profile,
            "scenario": self.scenario,
            "objective": self.plan.objective.objective_id,
            "release": self.plan.objective.release_id,
            "revision": self.plan.revision,
            "rankingVersion": self.plan.ranking_version,
            "sequenceVersion": self.plan.orchestration_version,
            "status": self.plan.status,
            "active": active,
            "sequence": [
                {
                    "id": row.reference.content_revision,
                    "kind": row.reference.kind,
                    "version": row.reference.template_version,
                    "completed": row.completed,
                }
                for row in self.plan.blocks
            ],
            "block": block,
            "activity": state,
            "mode": mode,
            "review": review is not None,
            "choice": self.choice,
            "choiceScope": self.choice_scope,
            "availableChoices": available_choices,
            "pending": self.pending is not None,
            "notice": self.notice,
            "checkpointOutcome": self.checkpoint,
            "remediation": self.saved_plan is not None,
            "canStartRemediation": self.profile == 4
            and self.saved_plan is None
            and self.scenario == "ready",
            "canReturn": self.saved_plan is not None and self.plan.status == "complete",
            "savedPreference": scope.context.preferences.presentation,
        }

    def presentation(self, choice, regenerate=False, scope="explanation"):
        if choice not in CHOICES:
            raise ValueError("That presentation is unavailable.")
        if scope not in ("explanation", "session"):
            raise ValueError("Unknown presentation scope.")
        _, eligible, _, _ = self.projection()
        supported = {
            "simple": BlockKind.EXPLANATION,
            "detailed": BlockKind.EXPLANATION,
            "steps": BlockKind.VISUAL_EXPLANATION,
            "visual": BlockKind.VISUAL_EXPLANATION,
            "example": BlockKind.WORKED_EXAMPLE,
            "interactive": BlockKind.SIMULATION,
        }
        if choice in supported and supported[choice] not in {
            row.revision.kind for row in eligible.values()
        }:
            raise ValueError("That format is unavailable for this objective.")
        old_choice = self.choice
        self.choice = choice
        self.choice_scope = scope
        _, self.choice_target = CHOICES[choice]
        if regenerate and self.pending and old_choice == choice:
            return
        self.pending = None
        self.notice = "Presentation updated for this experience."
        strategy = ALTERNATIVES.get(choice, Strategy.DIRECT)
        kind = {
            Strategy.VISUAL: BlockKind.VISUAL_EXPLANATION,
            Strategy.WORKED_EXAMPLE: BlockKind.WORKED_EXAMPLE,
            Strategy.RECALL: BlockKind.SIMULATION,
        }.get(strategy, BlockKind.EXPLANATION)
        library = InMemoryContentRepository()
        scope, eligible, _, _ = self.projection(library)
        scope = replace(
            scope, model_sources=scope.display_sources, consent=Consent.ACTIVE
        )
        service = FixtureContentService(library, POLICY)
        request = ContentRequest(
            kind,
            PresentationSpec(
                strategy, detail=Level.HIGH if choice == "detailed" else Level.STANDARD
            ),
        )
        lookup = service.resolve(request, lambda: scope)
        if regenerate or choice in ("steps", "detailed"):
            if regenerate or lookup.status.value != "exact":
                predecessor = (
                    lookup.selected.revision.revision_id if lookup.selected else None
                )
                lookup = service.resolve(
                    request,
                    lambda: scope,
                    sources=(SOURCE,),
                    generator=DeterministicRecallGenerator(),
                    after_revision=predecessor,
                )
        if lookup.selected and lookup.selected.revision.revision_id in eligible:
            self.choice_target = lookup.selected.revision.revision_id
        self.pending = lookup.pending_revision
        if self.pending:
            self.notice = "An alternative is awaiting review. You can continue with the available content."
        elif regenerate and lookup.status.value != "exact":
            self.notice = "A new alternative is unavailable. You can continue with the available content."
        self.replan(EventTrigger.PRESENTATION_REQUEST, replace_active=True)

    def apply(self, body):
        operation = body["operation"]
        active = self.plan.active
        if operation == "activity" and active and active.content_revision != CHECKPOINT:
            runtime, key = self.runtime(active.content_revision)
            result = runtime.run(self.activity_states.get(key), body["action"])
            self.activity_states[key] = result["snapshot"]
        elif operation == "mode" and active and active.kind == BlockKind.SIMULATION:
            key = self.plan.objective, active.content_revision
            previous = self.modes.get(key, "guided")
            self.modes[key] = body["mode"]
            try:
                self.runtime(active.content_revision)[0].run()
            except ValueError:
                self.modes[key] = previous
                raise
        elif (
            operation == "continue" and active and active.content_revision != CHECKPOINT
        ):
            runtime, key = self.runtime(active.content_revision)
            if not runtime.run(self.activity_states.get(key))["completed"]:
                raise ValueError("Complete the activity before continuing.")
            self.plan = record_block_completion(
                self.plan, active, expected_revision=self.plan.revision
            )
            if self.choice != "automatic" and self.choice_scope == "explanation":
                self.choice = "automatic"
                self.choice_target = None
                self.replan(EventTrigger.PRESENTATION_REQUEST)
        elif (
            operation == "checkpoint"
            and active
            and active.content_revision == CHECKPOINT
        ):
            self.checkpoint = mock_checkpoint(body["outcome"])["outcome"]
            if self.checkpoint in ("correct_independent", "completed"):
                self.plan = record_block_completion(
                    self.plan, active, expected_revision=self.plan.revision
                )
            elif self.checkpoint == "incorrect_independent":
                self.changed = True
                self.replan(EventTrigger.DIFFICULTY_EVIDENCE)
        elif operation in ("presentation", "regenerate"):
            self.presentation(
                body.get("choice", self.choice),
                regenerate=operation == "regenerate",
                scope=body.get("scope", self.choice_scope),
            )
        elif operation in ("academic", "difficulty"):
            self.changed = True
            self.replan(
                EventTrigger.ACADEMIC_CONTEXT_CHANGED
                if operation == "academic"
                else EventTrigger.DIFFICULTY_EVIDENCE
            )
            self.notice = (
                "Your learning plan was checked against the updated practice context."
            )
        elif operation == "authorization":
            previous = self.plan
            previous_scenario = self.scenario
            self.scenario = body["scenario"]
            objective = (
                replace(previous.objective, release_id="lab-release-v2")
                if body.get("newRelease")
                else previous.objective
            )
            try:
                # Phase 2 needs the old release to invalidate the previous plan.
                _, _, ranked, _ = catalog(
                    self.profile, self.scenario, objective=objective
                )
                event = ReplanEvent(
                    uuid4().hex,
                    previous.experience_id,
                    previous.revision,
                    EventTrigger.AUTHORIZATION_CHANGED,
                )
                self.plan = replan_fixture_experience(previous, event, ranked).plan
            except ValueError:
                self.scenario = previous_scenario
                raise
            if objective != previous.objective:
                self.activity_states.clear()
            self.pending = None
            self.notice = "Content access was checked again."
            self.remove_invalid_states()
        elif (
            operation == "remediation"
            and self.profile == 4
            and self.saved_plan is None
            and self.scenario == "ready"
        ):
            self.saved_plan = self.plan
            self.saved_choice = self.choice, self.choice_target
            self.saved_checkpoint, self.checkpoint = self.checkpoint, None
            self.pending = None
            _, _, _, self.plan = catalog(
                self.profile,
                self.scenario,
                objective=replace(
                    PREREQUISITE, release_id=self.plan.objective.release_id
                ),
            )
            self.choice, self.choice_target = "automatic", None
            self.notice = "Mock academic support opened a prerequisite review."
        elif (
            operation == "return"
            and self.saved_plan is not None
            and self.plan.status == "complete"
        ):
            release = self.plan.objective.release_id
            self.plan, self.saved_plan = self.saved_plan, None
            self.choice, self.choice_target = self.saved_choice
            self.saved_choice = None
            self.checkpoint, self.saved_checkpoint = self.saved_checkpoint, None
            self.pending = None
            if release != self.plan.objective.release_id:
                self.apply(
                    {
                        "operation": "authorization",
                        "scenario": self.scenario,
                        "newRelease": True,
                    }
                )
            else:
                self.replan(EventTrigger.REMEDIATION_RETURN)
            self.notice = "Mock academic support cleared the return to recall."
        else:
            raise ValueError("That action is unavailable at this step.")


class FixtureLectureWorkspace:
    """Development adapter: two sub-concepts and a whole check, with no academic writes."""

    def __init__(self, profile, recall_plan):
        plans = [
            catalog(profile, "ready", objective=objective)[3]
            for objective in (PREREQUISITE, PREDICTED_POSITIVES, PRECISION)
        ]
        self.parts = [
            *(Workspace(profile, plan) for plan in plans),
            Workspace(profile, recall_plan),
        ]
        self.phase = 0
        self.revision = 1
        self.intermediate_pending = False
        self.intermediate_done = False
        self.intermediate_outcome = None
        self.whole_outcome = None
        self.session_choice = "automatic"
        self.notice = ""

    def journey(self):
        # The fixture catalog uses one mock checkpoint ID for each objective. Scope
        # references here to their sub-concept before composing the lecture plan.
        plans = []
        for part in self.parts:
            plan = part.plan
            references = {
                block.reference: replace(
                    block.reference,
                    content_revision=f"{plan.objective.objective_id}:{block.reference.content_revision}",
                )
                for block in plan.blocks
            }
            plans.append(
                replace(
                    plan,
                    blocks=tuple(
                        replace(block, reference=references[block.reference])
                        for block in plan.blocks
                    ),
                    checkpoint=references.get(plan.checkpoint),
                )
            )
        recall = plans[-1]
        intermediate = BlockReference(
            "lab-intermediate-check", BlockKind.PRACTICE_CHECKPOINT, 1
        )
        whole = BlockReference(
            "lab-whole-concept-checkpoint", BlockKind.PRACTICE_CHECKPOINT, 1
        )
        journey = compose_fixture_journey(
            replace(OBJECTIVE, objective_id="classification-outcomes"),
            tuple(plans),
            whole,
            intermediate_checks={
                recall.blocks[0].reference.content_revision: (intermediate,)
            },
        )
        return journey

    def view(self, token, review=None):
        part = self.parts[min(self.phase, len(self.parts) - 1)]
        data = part.view(token, review if self.phase < len(self.parts) else None)
        try:
            journey = self.journey()
        except ValueError:
            # An authorization change can make a required plan unavailable.
            # Keep the unavailable state visible without composing revoked blocks.
            journey = None
        data["revision"] = self.revision
        data["journey"] = [
            {
                "objective": entry.objective_id,
                "id": entry.reference.content_revision,
                "stage": entry.stage,
                "required": entry.required,
                "completed": entry.reference in journey.completed
                or (entry.stage == "intermediate_check" and self.intermediate_done)
                or (
                    entry.stage == "whole_concept_checkpoint"
                    and self.phase == len(self.parts) + 1
                ),
            }
            for entry in (journey.entries if journey is not None else ())
        ]
        data["journeyPhase"] = self.phase
        data["journeyProgress"] = sum(row["completed"] for row in data["journey"])
        data["canStartRemediation"] = (
            self.phase == len(self.parts) - 1 and data["canStartRemediation"]
        )
        if self.intermediate_pending or self.phase >= len(self.parts):
            check_id = (
                "lab-intermediate-check"
                if self.intermediate_pending
                else "lab-whole-concept-checkpoint"
            )
            done = self.phase == len(self.parts) + 1
            data.update(
                status="complete" if done else "ready",
                active=None if done else check_id,
                sequence=[
                    {
                        "id": check_id,
                        "kind": "practice_checkpoint",
                        "version": 1,
                        "completed": done,
                    }
                ],
                block=None
                if done
                else {
                    "id": check_id,
                    "kind": "practice_checkpoint",
                    "version": 1,
                    "payload": {},
                    "modes": ["guided"],
                },
                activity=None,
                review=False,
                checkpointOutcome=self.intermediate_outcome
                if self.intermediate_pending
                else self.whole_outcome,
            )
        data["notice"] = self.notice or data["notice"]
        return data

    def apply(self, body):
        operation = body["operation"]
        if self.phase == len(self.parts) + 1:
            raise ValueError("The sample lecture is complete.")
        if self.intermediate_pending:
            if operation != "checkpoint":
                raise ValueError("Complete the current understanding check first.")
            outcome = mock_checkpoint(body["outcome"])["outcome"]
            self.intermediate_outcome = outcome
            if outcome == "incorrect_independent":
                current = self.parts[-1]
                if current.choice == "automatic":
                    current.changed = True
                    current.replan(EventTrigger.DIFFICULTY_EVIDENCE)
                    self.notice = "Review the guided explanation before continuing. This is fixture feedback only."
                else:
                    self.notice = "The check suggests extra guidance. Your selected presentation remains in place."
            if outcome in (
                "correct_independent",
                "completed",
                "assisted",
                "incorrect_independent",
            ):
                self.intermediate_pending = False
                self.intermediate_done = True
            self.revision += 1
            return
        if self.phase == len(self.parts):
            if operation != "checkpoint":
                raise ValueError("The whole-concept check is the current step.")
            self.whole_outcome = mock_checkpoint(body["outcome"])["outcome"]
            if self.whole_outcome in ("correct_independent", "completed"):
                self.phase += 1
            elif self.whole_outcome == "incorrect_independent":
                self.notice = "Review the lecture before retrying this synthetic check."
            self.revision += 1
            return
        part = self.parts[self.phase]
        previous = part.plan
        part.apply(body)
        if operation == "presentation":
            self.session_choice = (
                part.choice if part.choice_scope == "session" else "automatic"
            )
        if (
            self.phase == len(self.parts) - 1
            and operation == "continue"
            and not self.intermediate_done
            and previous.active == previous.blocks[0].reference
            and part.plan.active != previous.active
        ):
            self.intermediate_pending = True
        if (
            part.plan.status == "complete"
            and operation == "checkpoint"
            and part.saved_plan is None
        ):
            self.phase += 1
            self.notice = "Continue to the next part of this synthetic lecture."
            if self.phase < len(self.parts) and self.session_choice != "automatic":
                try:
                    self.parts[self.phase].presentation(
                        self.session_choice, scope="session"
                    )
                except ValueError:
                    self.notice = "Your selected format is unavailable for this objective. It remains selected for eligible later objectives."
        self.revision += 1


class WorkspaceStore:
    """Process-local synthetic repository. Browser storage holds only a versioned handle."""

    def __init__(self):
        self.records = {}

    def handle(self, body):
        operation = body["operation"]
        if operation == "start":
            profile = body["profile"]
            _, _, _, plan = catalog(profile, "ready")
            if len(self.records) >= 128:
                self.records.pop(next(iter(self.records)))
            token = uuid4().hex
            workspace = self.records[token] = (
                FixtureLectureWorkspace(profile, plan)
                if body.get("journey") is True
                else Workspace(profile, plan)
            )
        else:
            token = body.get("token")
            if (
                type(body.get("version")) is not int
                or body["version"] != VERSION
                or token not in self.records
            ):
                raise ValueError(
                    "This saved experience is obsolete or unavailable. Start a new fixture."
                )
            workspace = self.records[token]
            if operation not in ("resume", "review"):
                if body.get("revision") != workspace.revision:
                    raise ValueError(
                        "The experience changed. Refresh before trying again."
                    )
                workspace.apply(body)
        return workspace.view(token, body["review"] if operation == "review" else None)
