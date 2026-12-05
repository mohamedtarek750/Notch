"""Process-local fixture lab. No records are written to production event or preference services."""

from dataclasses import asdict, dataclass, field
from uuid import uuid4

from apps.learning.personalization import SavedPreferences
from apps.learning.preference_evolution import (
    Decision,
    SuggestionState,
    decide,
    propose,
)
from apps.learning.presentation_ranking import ProfileSignals, resolve_profile
from scripts.activity_lab import OBJECTIVE, PROFILES, catalog
from scripts.effectiveness_fixtures import (
    REFERENCES,
    SCENARIOS,
    FixtureHistory,
    fixture_history,
)
from scripts.personalization_verification import run_connected_fixture

DEMO_SCENARIOS = {**SCENARIOS, "connected": "Connected checkpoint verification"}


@dataclass
class Demo:
    profile: int
    scenario: str
    preferences: SavedPreferences
    suggestion: SuggestionState = field(default_factory=SuggestionState)
    day: int = 0
    connected_history: FixtureHistory | None = None

    def view(self, token, decision=None):
        if self.scenario == "connected" and self.connected_history is None:
            self.connected_history = run_connected_fixture(self.profile)
        history = self.connected_history or fixture_history(
            self.profile, OBJECTIVE, self.scenario
        )
        evaluation, estimates = history.result()
        excluded = frozenset(
            ref.content_revision
            for ref in REFERENCES.values()
            if ref not in history.authorized[OBJECTIVE]
        )
        return self._ranked_view(
            token, decision, evaluation, estimates, excluded, history
        )

    def _ranked_view(self, token, decision, evaluation, estimates, excluded, history):
        def rankings():
            options = {
                "excluded_revisions": excluded,
                "saved_preferences": self.preferences,
            }
            baseline = catalog(
                self.profile, "ready", profile_signals=ProfileSignals(), **options
            )
            signals = estimates.ranking_signals(OBJECTIVE, "recall")
            after = catalog(self.profile, "ready", profile_signals=signals, **options)
            return baseline, after, resolve_profile(after[0].context, signals)

        baseline, after, resolved = rankings()
        eligible = frozenset(
            block.presentation for block in after[2].blocks if block.presentation
        )
        self.suggestion = propose(
            self.suggestion, self.preferences, estimates, eligible, day=self.day
        )
        if decision is not None:
            self.suggestion, self.preferences = decide(
                self.suggestion, self.preferences, Decision(decision), day=self.day
            )
            baseline, after, resolved = rankings()

        def rows(projection):
            return [
                {
                    "id": block.reference.content_revision,
                    "kind": block.reference.kind,
                    "style": block.presentation,
                    "score": float(block.score) if block.score is not None else None,
                }
                for block in projection[2].blocks
            ]

        return {
            "token": token,
            "fixtureOnly": True,
            "profile": self.profile,
            "profiles": [profile[0] for profile in PROFILES],
            "scenario": self.scenario,
            "scenarios": DEMO_SCENARIOS,
            "day": self.day,
            "saved": self.preferences.presentation,
            "suggestion": asdict(self.suggestion.pending)
            if self.suggestion.pending
            else None,
            "nextOfferDay": self.suggestion.next_offer_day,
            "before": rows(baseline),
            "after": rows(after),
            "plan": [row.reference.kind for row in after[3].blocks],
            "associations": [
                {
                    "outcome": row.outcome.outcome_id,
                    "correct": row.outcome.correct,
                    "evidence": row.outcome.evidence,
                    "family": row.outcome.family,
                    "objective": row.outcome.objective.objective_id,
                    "status": row.status,
                    "exposures": [exposure.exposure_id for exposure in row.exposures],
                }
                for row in evaluation.academic
            ],
            "exposures": [
                {
                    "id": row.exposure_id,
                    "style": row.presentation,
                    "revision": row.block.content_revision,
                    "objective": row.objective.objective_id,
                    "position": row.position,
                }
                for row in history.exposures
            ],
            "engagement": [asdict(row) for row in evaluation.engagement],
            "feedback": [asdict(row) for row in evaluation.subjective],
            "estimates": asdict(estimates),
            "resolved": {
                key: str(value.scope) for key, value in resolved.effectiveness.items()
            },
        }


class EffectivenessStore:
    def __init__(self):
        self.records = {}

    def handle(self, body):
        operation = body["operation"]
        if operation == "start":
            profile, scenario = body["profile"], body["scenario"]
            if (
                type(profile) is not int
                or not 0 <= profile < len(PROFILES)
                or scenario not in DEMO_SCENARIOS
            ):
                raise ValueError("Unknown lab profile or scenario")
            if len(self.records) >= 128:
                self.records.pop(next(iter(self.records)))
            token = uuid4().hex
            demo = self.records[token] = Demo(
                profile, scenario, SavedPreferences(presentation=PROFILES[profile][1])
            )
        else:
            token = body.get("token")
            if token not in self.records or operation not in ("advance", "decision"):
                raise ValueError("Start a synthetic lab scenario first")
            demo = self.records[token]
            if operation == "advance":
                demo.day += 1
        return demo.view(token, body["decision"] if operation == "decision" else None)
