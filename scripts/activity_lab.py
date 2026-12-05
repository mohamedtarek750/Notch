"""Run the isolated Activity Lab on loopback with synthetic content and outcomes."""

import argparse
import json
import os
import subprocess
from dataclasses import asdict, replace
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")

import django

django.setup()

from apps.learning.activity_runtime import MODES, Activity, mock_checkpoint  # noqa: E402
from apps.learning.learning_blocks import BLOCK_REGISTRY, BlockKind  # noqa: E402
from apps.learning.learning_content import (  # noqa: E402
    AcademicReview,
    ApprovalPolicy,
    ContentRevision,
    ContentScope,
    InMemoryContentRepository,
    PresentationSpec,
    RecallPayload,
    SourceRevision,
    Strategy,
    TextPayload,
    VisualPayload,
    as_candidate,
    delivery_eligible,
)
from apps.learning.learning_sequence import plan_fixture_experience  # noqa: E402
from apps.learning.personalization import (  # noqa: E402
    Approval,
    ContentCandidate,
    KnowledgeContext,
    ObjectiveRef,
    PersonalizationContext,
    SavedPreferences,
)
from apps.learning.presentation_ranking import (  # noqa: E402
    FixtureEligibility,
    PresentationCandidate,
    Signal,
    rank_fixture_candidates,
)
from scripts.effectiveness_fixtures import fixture_history  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "Notch-Demo/frontend/dev/activity-lab"
FIXTURE = json.loads(
    (ROOT / "tests/fixtures/personalization-recall-v1.json").read_text(encoding="utf-8")
)
POLICY = ApprovalPolicy()
OBJECTIVE = ObjectiveRef(
    FIXTURE["course_id"], "lab-release-v1", FIXTURE["objective_id"]
)
SOURCE = SourceRevision("lab-material-v1", "lab-evidence-v1")
EVIDENCE = frozenset({SOURCE.evidence_id})
PROFILES = (
    ("Beginner · visual", "steps", 0.25, "developing", "proceed"),
    ("Intermediate · interactive", "example", 0.55, "developing", "proceed"),
    ("Advanced · concise", "short", 0.90, "mastered", "proceed"),
    ("Cold start · unknown", None, None, "not_assessed", "proceed"),
    ("Prerequisite gap", "steps", 0.20, "developing", "diagnostic_first"),
    (
        "Conflicting preference and effectiveness",
        "short",
        0.50,
        "developing",
        "proceed",
    ),
)
CONTENTS = (
    (
        "explanation",
        BlockKind.EXPLANATION,
        Strategy.DIRECT,
        TextPayload(
            (
                "Recall asks what fraction of actual positives were detected.",
                "Divide true positives by true positives plus false negatives.",
            )
        ),
    ),
    (
        "visual",
        BlockKind.VISUAL_EXPLANATION,
        Strategy.VISUAL,
        VisualPayload(
            ("Actual positives", "Detected positives", "Missed positives"),
            ((0, 1), (0, 2)),
            "Actual positives split into detected positives and missed positives.",
        ),
    ),
    (
        "example",
        BlockKind.WORKED_EXAMPLE,
        Strategy.WORKED_EXAMPLE,
        TextPayload(
            (
                "Start with six detected positives and four missed positives.",
                "Add them to find ten actual positives.",
                "Divide six by ten to get three fifths, or 60% recall.",
            )
        ),
    ),
    (
        "exercise",
        BlockKind.GUIDED_EXERCISE,
        Strategy.GUIDED_EXERCISE,
        TextPayload(
            (
                "Identify the cell for a detected actual positive.",
                "Locate the missed actual positives, then add both counts.",
                "Compare the detected count with the total you just found.",
            )
        ),
    ),
    (
        "recall",
        BlockKind.SIMULATION,
        Strategy.RECALL,
        RecallPayload(**FIXTURE["configuration"]),
    ),
)
CHECKPOINT = "lab-checkpoint"


def catalog(
    profile: int,
    scenario: str,
    *,
    objective=OBJECTIVE,
    temporary=None,
    target=None,
    changed=False,
    library=None,
    profile_signals=None,
    excluded_revisions=frozenset(),
    saved_preferences=None,
    session_ref=None,
):
    if (
        type(profile) is not int
        or not 0 <= profile < len(PROFILES)
        or scenario not in ("ready", "invalid", "obsolete", "revoked")
    ):
        raise ValueError("Unknown lab profile or scenario.")
    _, preference, estimate, band, advice = PROFILES[profile]
    if changed:
        estimate, band = 0.55, "developing"
    context = PersonalizationContext(
        UUID(int=profile + 1),
        session_ref if session_ref is not None else UUID(int=profile + 101),
        objective,
        KnowledgeContext(
            "recall", estimate, 0 if estimate is None else 3, band, advice, "synthetic"
        ),
        saved_preferences
        if saved_preferences is not None
        else SavedPreferences(presentation=preference),
        temporary,
        EVIDENCE,
    )
    templates = {
        key: definition.required_accessibility
        for key, definition in BLOCK_REGISTRY.items()
    }
    normal = ContentScope(
        context, FixtureEligibility(objective, EVIDENCE, templates), frozenset({SOURCE})
    )
    library = library if library is not None else InMemoryContentRepository()
    contents = CONTENTS
    if objective.objective_id != OBJECTIVE.objective_id:
        fixture_sections = {
            "actual-positives.identify": (
                "Actual positives are cases known to belong to the positive class.",
                "A prediction can detect an actual positive or miss it. Both count as actual positives.",
            ),
            "predicted-positives.identify": (
                "Predicted positives are cases the model labels as positive.",
                "They include correct detections and false alarms. Compare this column with actual positives.",
            ),
            "precision.calculate": (
                "Precision asks what fraction of predicted positives are correct.",
                "Divide true positives by true positives plus false positives.",
            ),
        }
        contents = (
            (
                "prerequisite",
                BlockKind.EXPLANATION,
                Strategy.DIRECT,
                TextPayload(
                    fixture_sections.get(
                        objective.objective_id,
                        fixture_sections["actual-positives.identify"],
                    )
                ),
            ),
        )
    for name, kind, strategy, payload in contents:
        version = 2 if name == "recall" and scenario == "obsolete" else 1
        if name == "recall" and scenario == "invalid":
            payload = replace(payload, tp=1001)
        revision = ContentRevision(
            f"lab-{name}",
            f"lab-{name}-v1",
            objective,
            kind,
            kind.value,
            version,
            PresentationSpec(strategy),
            payload,
            (SOURCE,),
            POLICY.version,
        )
        if name == "recall" and scenario in ("obsolete", "invalid"):
            try:
                library.add(revision, normal, POLICY)
            except ValueError:
                continue
            raise AssertionError("Invalid fixture passed content validation")
        library.add(revision, normal, POLICY)
        library.review(
            revision.revision_id,
            AcademicReview(Approval.APPROVED, "lab-reviewer", POLICY.version),
            normal,
            POLICY,
        )
    scope = (
        replace(normal, display_sources=frozenset())
        if scenario == "revoked"
        else normal
    )
    eligible = {
        row.revision.revision_id: row
        for row in library.revisions(objective)
        if row.revision.revision_id not in excluded_revisions
        and delivery_eligible(row, scope, POLICY)
    }
    candidates = []
    for row in eligible.values():
        candidate = as_candidate(row.revision, row.approval)
        kind = row.revision.kind
        if kind == BlockKind.SIMULATION:
            candidate = replace(candidate, presentation="example")
        elif kind == BlockKind.GUIDED_EXERCISE:
            candidate = replace(candidate, presentation="steps")
        if target and candidate.content_revision == target:
            candidate = replace(candidate, presentation=temporary)
        elif target and candidate.presentation == temporary:
            candidate = replace(candidate, presentation=None)
        if changed and kind in (BlockKind.GUIDED_EXERCISE, BlockKind.SIMULATION):
            candidate = replace(
                candidate,
                knowledge_by_band={
                    "developing": Signal(1 if kind == BlockKind.GUIDED_EXERCISE else 0)
                },
            )
        candidates.append(candidate)
    if scenario != "revoked":
        candidates.append(
            PresentationCandidate(
                CHECKPOINT,
                ContentCandidate(
                    objective,
                    BlockKind.PRACTICE_CHECKPOINT,
                    1,
                    {},
                    Approval.APPROVED,
                    EVIDENCE,
                ),
            )
        )
    if profile_signals is None:
        _, effectiveness = fixture_history(profile, objective).result()
        signals = effectiveness.ranking_signals(objective, context.knowledge.concept_id)
    else:
        signals = profile_signals
    ranked = rank_fixture_candidates(
        context, tuple(candidates), scope.eligibility, signals
    )
    plan = plan_fixture_experience("lab-experience", ranked)
    return scope, eligible, ranked, plan


def data(profile: int, scenario: str) -> dict:
    return catalog_data(catalog(profile, scenario), scenario)


def catalog_data(projection, scenario: str) -> dict:
    scope, eligible, ranked, plan = projection
    blocks = [
        {
            "id": row.revision.revision_id,
            "kind": row.revision.kind,
            "version": row.revision.template_version,
            "payload": asdict(row.revision.payload),
            "modes": MODES
            if row.revision.kind == BlockKind.SIMULATION
            else ("guided",),
        }
        for row in eligible.values()
    ]
    if scenario != "revoked":
        blocks.append(
            {
                "id": CHECKPOINT,
                "kind": "practice_checkpoint",
                "version": 1,
                "payload": {},
                "modes": [],
            }
        )
    return {
        "fixtureOnly": True,
        "profiles": [profile[0] for profile in PROFILES],
        "readiness": scope.context.knowledge.recommended_action,
        "status": plan.status,
        "plan": [block.reference.content_revision for block in plan.blocks],
        "ranking": [block.reference.content_revision for block in ranked.blocks],
        "blocks": blocks,
    }


def transition(body: dict) -> dict:
    scope, eligible, _, plan = catalog(body["profile"], body["scenario"])
    revision = body["revision"]
    if revision == CHECKPOINT and plan.checkpoint is not None:
        return mock_checkpoint(body["outcome"])
    if revision not in eligible:
        raise ValueError("Content is unavailable or revoked.")
    return Activity(eligible[revision], scope, body["mode"]).run(
        body.get("snapshot"), body.get("action")
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=3064)
    port = parser.parse_args().port
    from scripts.effectiveness_lab import EffectivenessStore
    from scripts.personalized_workspace import WorkspaceStore

    workspaces = WorkspaceStore()
    effectiveness = EffectivenessStore()
    bundle = subprocess.check_output(["node", str(WEB / "bundle.cjs")], cwd=WEB)
    workspace_bundle = subprocess.check_output(
        ["node", str(WEB / "bundle.cjs"), "--workspace"], cwd=WEB
    )
    effectiveness_bundle = subprocess.check_output(
        ["node", str(WEB / "bundle.cjs"), "--effectiveness"], cwd=WEB
    )
    static = {
        "/": ("text/html; charset=utf-8", (WEB / "index.html").read_bytes()),
        "/app.js": ("text/javascript; charset=utf-8", bundle),
        "/lab.css": ("text/css; charset=utf-8", (WEB / "lab.css").read_bytes()),
        "/workspace": (
            "text/html; charset=utf-8",
            (WEB / "workspace.html").read_bytes(),
        ),
        "/workspace.js": ("text/javascript; charset=utf-8", workspace_bundle),
        "/effectiveness": (
            "text/html; charset=utf-8",
            (WEB / "effectiveness.html").read_bytes(),
        ),
        "/effectiveness.js": ("text/javascript; charset=utf-8", effectiveness_bundle),
        "/effectiveness.css": (
            "text/css; charset=utf-8",
            (WEB / "effectiveness.css").read_bytes(),
        ),
        "/workspace.css": (
            "text/css; charset=utf-8",
            (WEB / "workspace.css").read_bytes(),
        ),
        "/notch-tokens.css": (
            "text/css; charset=utf-8",
            (WEB.parent.parent / "app/notch-tokens.css").read_bytes(),
        ),
        "/notch-type.css": (
            "text/css; charset=utf-8",
            (WEB.parent.parent / "app/notch-type.css").read_bytes(),
        ),
    }
    fonts = WEB.parent.parent / "public/brand/fonts"
    for name in (
        "inter.woff2",
        "plex-arabic-400.woff2",
        "plex-arabic-500.woff2",
        "plex-arabic-600.woff2",
        "plex-arabic-700.woff2",
        "stix-two-math.woff2",
    ):
        static[f"/brand/fonts/{name}"] = ("font/woff2", (fonts / name).read_bytes())

    class Handler(BaseHTTPRequestHandler):
        allowed_origins = {
            f"http://127.0.0.1:{port}",
            f"http://localhost:{port}",
            *filter(
                None,
                os.environ.get("NOTCH_ACTIVITY_LAB_ALLOWED_ORIGINS", "").split(","),
            ),
        }

        def send_body(self, status, mime, content):
            self.send_response(status)
            origin = self.headers.get("Origin")
            if origin in self.allowed_origins:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(content)))
            self.send_header("Cache-Control", "no-store")
            self.send_header(
                "Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'"
            )
            self.end_headers()
            self.wfile.write(content)

        def send_json(self, status, content):
            self.send_body(status, "application/json", json.dumps(content).encode())

        def do_OPTIONS(self):
            origin = self.headers.get("Origin")
            if origin not in self.allowed_origins:
                self.send_json(403, {"error": "Lab request denied."})
                return
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Vary", "Origin")
            self.end_headers()

        def do_GET(self):
            url = urlsplit(self.path)
            if url.path in static:
                self.send_body(200, *static[url.path])
            elif url.path == "/fixture":
                query = parse_qs(url.query)
                try:
                    self.send_json(
                        200,
                        data(
                            int(query.get("profile", ["0"])[0]),
                            query.get("scenario", ["ready"])[0],
                        ),
                    )
                except ValueError as error:
                    self.send_json(400, {"error": str(error)})
            else:
                self.send_json(404, {"error": "Lab path unavailable."})

        def do_POST(self):
            if (
                self.path
                not in ("/activity", "/workspace-state", "/effectiveness-state")
                or self.headers.get_content_type() != "application/json"
                or self.headers.get("Origin") not in (None, *self.allowed_origins)
            ):
                self.send_json(403, {"error": "Lab request denied."})
                return
            try:
                amount = int(self.headers.get("Content-Length", "0"))
                if not 0 < amount <= 16384:
                    raise ValueError("Invalid lab request size.")
                body = json.loads(self.rfile.read(amount))
                if not isinstance(body, dict):
                    raise ValueError("Invalid lab request.")
                self.send_json(
                    200,
                    {
                        "/workspace-state": workspaces.handle,
                        "/effectiveness-state": effectiveness.handle,
                        "/activity": transition,
                    }[self.path](body),
                )
            except ValueError as error:
                self.send_json(400, {"error": str(error)})
            except KeyError, TypeError:
                self.send_json(400, {"error": "Invalid lab request."})

    with HTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"Activity Lab · http://127.0.0.1:{port}/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
