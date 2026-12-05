# Student Portal implementation checkpoint

WP0 mapped the working tree at P0 checkpoint `19061fac827a85fc4fcb6a6974a62e811cf92b63`. The supplied specification is under `docs/Notch_Student_Portal_Codex_Package/notch_student_portal/`. Existing academic and security decisions continue to apply. PostgreSQL 18 is configured in `compose.yaml`.

| WP | Reusable implementation and authority | Current gap or change |
|---|---|---|
| 1 | `apps/accounts/api.py` exposes authenticated `/me`, `/me/preferences`, `/consent` and `/me/data`. `apps/accounts/permissions.py` and `apps/courses` authorize course membership. | Existing ST3/ST18 now save the supported presentation preference using the account API. First access offers a skippable home link. Learner-specific and concept-specific defaults, and a first-access assessment policy, remain open. |
| 2 | `apps/learning/learning_page.py` exposes released structure, readiness, next action and warning events. `apps/learning/lectures.py` groups released concepts by source metadata. `apps/learning/models.py` owns the existing session. The live course route renders `features/student/portal/learning/learning-page.tsx`. | Scoped workspace content and intervention state to course/release and hid stale response data after a failed refresh. The lecture list can return to an objective with recent practice that is still in the released lecture structure. Exact activity and remediation resume remain open. Lecture metadata does not grant source display rights. |
| 3 | `apps/learning/domain/mastery.py` filters evidence and derives status. `apps/learning/api.py` writes versioned mastery snapshots. | `apps/learning/domain/tracing.py` supplies a replaceable tracer boundary. The existing BKT comparator, evidence counts, rounding and learner status rules are preserved. The existing pre-answer event field keeps its legacy semantics. Research model selection and evaluation remain open. |
| 4 | `apps/learning/domain/evidence.py` applies D43 thresholds, and `prerequisites.py` bounds traversal. The warning endpoint supports advisory override. | Existing diagnosis infers an answered check by the presence of an answer after a warning event. It has no authoritative episode, outcome, depth across consecutive interventions or durable return position. An episode must bind eligible deliveries to the original session. Diagnostic stopping and confirmation must not count unrelated, assisted or repeated-family attempts. |
| 5 | Official explanations use the existing tutor job and D43 presentation event. Material and evidence rights are owned by staff and checked independently of concept publication. | No validated activity registry, instructor approval lifecycle for generated variants, authorized instance resume, or live simulation verified. A renderer alone cannot authorize release. |
| 6 | `apps/learning/api.py` owns deliveries, hint tracking, validation, transactional attempts and evidence; `apps/staff/bank_catalog.py` owns bank eligibility. | Existing practice can target a released objective. Keep remediation delivery and outcomes tied to the future episode rather than creating a parallel bank or scoring path. |
| 7 | `apps/learning/api.py` and `engine/src/handlers.ts` implement official/document separation, guarded dispatch, protected exams and async polling. `apps/jobs/migrations/0003_tutor_consent_guard.py` installs the narrow live-claim check. | The workspace now asks official, objective-bound questions using the existing job path and shared feedback. Manual tutor style is local to the objective and does not update preferences. A rights-checked student source viewer and full academic support panel remain open. |
| 8 | Live home, enrolled courses, progress and exam routes already exist in the Student Portal. D21 has a purge command. D20 has the erase pathway. | `/me/data` returns placeholder mastery/event aggregates. The purge command exists, but recurring production execution was not verified. Unsupported academic tasks remain deferred. |
| 9 | Prior isolated P0 backend and graph/browser checks are recorded in `docs/backend/concept-approval-p0.md`. | Verify changed flows against real Django and PostgreSQL before considering the vertical slice complete. Production stays on hold for the container build and the existing Windows toolchain issue. |

No new database objects, migrations, academic identities, provider operations or P0 policy changes are required for this increment. The proposal for a persistent diagnosis episode belongs in the existing learning app after its evidence and stopping rules are settled. The activity release design must enforce mandatory validation and instructor authority before an activity can reach a learner. The older demo-only guidance applies to simulated screens, and live screens use the current frontend README and API contract. Shared tokens, layouts and demo fixtures are unchanged.

## Acceptance status

| Specification cases | Status for this increment |
|---|---|
| A01–A02 | Partial. Intercepted Chromium verifies the preference request, reload and temporary tutor-style override. Full first-access consent and preference persistence through real Django remain unverified together. |
| A03–A07 | Existing access and release boundaries reused. The isolated learning API suite exercises learner/course checks. Full publication-to-student and source-revocation scenarios were not rerun in this increment. |
| A08 | Partial. Last submitted practice reopens the corresponding currently released lecture objective. Exact content version, unfinished activity and episode resume are open. |
| A09–A12 | Existing D43 readiness and warning-event regressions run on PostgreSQL. |
| A13–A16 | Open. Current advisory flow does not constitute a durable diagnosis/remediation episode. |
| A17–A23 | Partial. Supported presentation preference and session-local override are available. Approved activity selection, simulation, generated-content validation and adaptive event behavior remain open. |
| A24–A28 | Existing delivery, grading and evidence services remain in use. The selected learning suite ran. This increment did not rerun the full concurrency, localization and exhaustion matrix. |
| A29 | Domain test passes with a substitute tracer. Evidence selection, evidence count and mastery status remain independent of the estimate. An alternate model was not enabled in product. |
| A30–A33 | Intercepted Chromium checks the objective-bound official request and consent denial after queueing. The existing backend/engine safeguards are reused. This increment did not rerun the whole worker or protected-exam matrix. |
| A34–A35 | Prior P0 verification available. Operational purge scheduling, full export and worker recovery were not reverified. |
| A36–A38 | Course navigation and unsupported API states verified with intercepted responses. Frontend unit suite includes the existing graph check. Full mobile, keyboard and real-Django browser coverage remain open. |
| A39–A40 | Fresh disposable test database used for learning API regressions. No schema changes in this increment. Populated upgrade and course-end/exam release matrix were not repeated. |

For integration, no migration or backfill is needed. Older clients can ignore the optional recent-practice field. Reverting this increment requires only reverting the application and documentation edits. Existing account preferences and academic records remain in their current tables.

## Verification runs

- `python -m pytest -q apps/learning/tests/test_learning_page.py apps/learning/tests/test_d43_events.py apps/learning/domain/tests` — **94 passed** on a fresh test database. The PostgreSQL 18 cluster identity was checked by its data directory before use. It listened only on `127.0.0.1:55971` and was stopped after the run.
- `npm run typecheck` and `npm test` — typecheck passed and **88 unit tests passed** in the isolated frontend copy.
- `node node_modules/@playwright/test/cli.js test --config playwright.workspace.local.config.ts` — **5 Chromium tests passed** using intercepted API responses. The temporary config targeted `live-course.spec.ts` and started live-mode Webpack dev with the prior locally compiled Tailwind stylesheet. This verified browser behavior and request contracts. Real Django was exercised separately by pytest.
- `npm run build` — **failed on Windows** with the previously documented Turbopack drive-letter alias error for React and React DOM. The prior Webpack CSS limitation and the unverified Linux/container build remain release gates. No production build is certified.
- `git diff --check` — passed. No application deployment, shared-database access or live AI provider calls.

## Decisions needed for the remaining vertical slice

- Agree which episode-bound independent attempts can confirm, clear or leave a suspected gap inconclusive. Keep D43's existing readiness thresholds and two-level traversal. The stopping rule must define exhaustion and exit explicitly before those outcomes affect academic routing.
- Identify the instructor-approved reference lesson, simulation and source material for the first live activity. The release path needs a validated activity revision and explicit evidence, display and approval checks. The phase may start with exploration-only behavior while scored activity evidence remains unapproved.
- Specify what the student may open from a citation under current material display rights. The staff source endpoint is outside the student route contract.
