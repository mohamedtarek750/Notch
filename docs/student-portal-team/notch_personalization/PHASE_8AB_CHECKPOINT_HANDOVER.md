# Person 2 Phase 8A/8B checkpoint handover

Checkpoint scope: `feature/student-personalization`, following published Phase 7A `ce982f1c154bddf6b9db85ac4ec9fa1f408e9040`. This is a development fixture and a student-facing structural foundation, not an authorized production learning release. The Activity Lab remains available separately. No database migration or real provider is involved.

## Current experience

The guarded route `/student/personalized-learning` and guarded course path `/student/courses/fixture-classification/lectures/sample` render `StudentLearningWorkspace` inside the existing Student Portal shell. In development with `NEXT_PUBLIC_NOTCH_PERSONALIZATION_FIXTURE=1`, My Courses exposes a clearly labelled synthetic CET351 entry, then a lecture link. Production routes do not expose the fixture. The ordinary Person 3 live course and lecture route remains authoritative for real course entities.

The workspace has a lecture roadmap with two concepts and four sub-concepts, current/completed indicators, required check count and a whole-concept check. Its middle panel presents a confusion matrix, explanation and versioned activity content, precision/recall formulas, answerable fixture questions, hints, feedback, Previous/Continue controls and a compact Personalize popover. Its right panel offers scripted contextual Chat and a four-page document viewer with page, zoom and PDF-open controls. The right panel explicitly states that no AI request is sent. The PDF and derived page images are synthetic and are not instructor-approved academic sources.

Automatic presentation is the default. The popover shows only `availableChoices` from the fixture projection, supports current-explanation and current-session scope, and can return to automatic. Saved global preferences are not mutated. The backend journey retains valid completed work, supports intermediate and required sub-concept checks, whole-concept checks, difficulty adaptation, prerequisite remediation and return, but the visible Student component has not been independently driven through every branch in a browser. The developer-only outcome injection controls remain in Activity Lab; the Student component shows answer choices. `fixture-checks.ts` maps answer correctness and hint usage to `correct_independent`, `incorrect_independent` or `assisted`, then sends the outcome through the existing fixture `checkpoint` operation. A shown hint remains assisted even if hidden before submission. These are mock outcomes, never Person 1 academic evidence.

## Component and interface map

| Location | Current role | Reuse and ownership |
|---|---|---|
| `features/student/live/student-learning-workspace.tsx` and `.module.css` | Dedicated Student fixture presentation, responsive three panels, Chat/Content, temporary controls | Structural visual reference for Person 3/tablet. Person 2 owns versioned middle activity/presentation behavior; coordinate before changing shell, roadmap, assistant or responsive composition. |
| `features/student/live/fixture-checks.ts` | Isolated synthetic questions and mock outcome mapping | Development only. Person 1's delivery, grading and evidence replace it in production. |
| `features/student/live/personalized-learning-preview.tsx` | Thin route adapter | Reuse as a guarded fixture entry; do not use as a live academic adapter. |
| `app/student/personalized-learning/` and `app/student/courses/[courseId]/[[...section]]/page.tsx` | Development guard, fixture PDF and course/lecture entry | Person 3 owns route composition. Coordinate navigation changes; never derive real entitlement from a fixture URL. |
| `features/student/portal/courses.tsx`, `context.tsx`, `navigation.tsx`, `features/student/live/workspace.tsx`, `components/layout/app-shell.tsx` | Existing portal composition and small fixture link/focused layout changes | Person 3 and shared shell ownership. Review on integration; keep live/demo separation. |
| `dev/activity-lab/workspace.tsx`, `middle-panel.tsx`, `renderers.tsx` | Development harness, versioned activity renderer registry and developer controls | Preserve Activity Lab. Reuse `Block`, `ActivityState`, `Action`, `Mode` and registry behavior; avoid importing its full `WorkspaceApp` into Student UI. |
| `scripts/personalized_workspace.py`, `scripts/activity_lab.py`, `apps/learning/learning_journey.py` | Process-local fixture state, operations and journey composition | Person 2 development adapter only; real permissions and progress must come from authoritative APIs. |
| `public/fixtures/classification-page-*.png`, `dev/activity-lab/classification-outcomes-synthetic.pdf` | Four-page isolated document and browser-visible page renderings | Synthetic review material only. Do not treat it as approved source evidence. |
| `postcss.config.mjs`, `next.config.ts`, `package.json`/lock | Working Tailwind compilation in Webpack preview and Next build | Shared frontend infrastructure; preserve the PostCSS pipeline when changing bundlers. |

The Student component currently consumes the Activity Lab's versioned renderer contract through `renderActivity`, but owns its shell and instructional question presentation. The fixture `/workspace-state` response carries an opaque token/version/revision, objective phase, sequence, block, activity state, eligible presentation choices, checkpoint outcome and remediation flags. Its POST operations are `start`, `resume`, `activity`, `continue`, `review`, `presentation`, `checkpoint`, `remediation` and `return`. These are development operations, not public OpenAPI. Keep the `Block` discriminant and version, `Action` shape, and expected-revision semantics stable until an explicitly reviewed shared contract replaces them.

## Layout and responsive state

Desktop uses a viewport-height three-column grid (roadmap 22%, learning remainder, assistant 29%) with independent panel overflow. At widths up to 850px, the layout switches to one visible panel with Learning/Roadmap/Chat-Content controls. This is also the **current tablet behavior**: there is no separately tuned tablet split, drawer, or landscape tablet acceptance yet. At a 390px browser viewport the roadmap and assistant switches were reachable with no horizontal document overflow in the observed state. Light and midnight themes use existing Notch tokens. The ordinary global shell remains compact on the focused lecture route. Browser captures were made at a normal 1440×900 desktop viewport and 390×844 mobile viewport.

![Light workspace](PHASE_8_LIGHT.jpg)

![Midnight workspace](PHASE_8_MIDNIGHT.jpg)

The eight local working captures in `Notch-Demo/frontend/.phase8-review/` are **not** publication artifacts. Only the two representative images above are included with this handover.

## Academic and team boundaries

Person 1 remains authoritative for canonical objectives, practice question selection, answer checking, assistance/independence disposition, evidence, mastery, diagnosis, remediation readiness and return authorization. The fixture answer key is bundled client-side and is never suitable for production. Its progress is instructional, not mastery. Production must bind the experience to Person 1's server delivery and accepted attempt result; no learner answer or key should be sent through the fixture API.

Person 3 owns the real Student course/lecture route, shell, responsive navigation, live session/CSRF, preference mutation and tutor/source capabilities. Reuse the dedicated middle presentation and renderer contracts, then replace the fixture adapter with an approved authenticated projection. Coordinate changes to `features/student/live/`, `features/student/portal/`, `app/student/`, shared shell and API clients with Person 3 before concurrent edits. The current Student Chat is scripted; it must not be relabelled AI Tutor. Student display rights and model use rights must be checked independently for any actual material. Instructor approval, active release and rights are still prerequisites for a live CET351 activity.

Person 1 and Person 3 feature heads and `integration/student-portal` were observed at `25eeb7a` when remote references were fetched for this checkpoint; no merge was performed. Recheck before integration. Person 3's tablet developer can reuse Notch tokens, the panel composition pattern, tab and panel controls, and fixture screenshots. They should own breakpoint behavior, keyboard and focus behavior and production course navigation. The `rendererFor`/`Block`/`Action` contract, fixture evaluation boundary and presentation eligibility behavior need Person 2 review before modification. API, evidence, source authorization and shared shell changes need Person 1/3 coordination under `FILE_OWNERSHIP.md` and `SHARED_CONTRACTS.md`.

## Verification and limits

At this checkpoint: `npm run build` completed, `npm run typecheck` completed, `npm test` reported 90 passing tests, and `git diff --check` found no whitespace errors. Backend fixture journey and composer tests passed (5 and 3 respectively); eight pure activity-runtime tests passed with one database-dependent test deselected. The database-dependent suite stalled while creating `test_adaptive_learning`, so those tests are not counted as passing. Browser interaction verified course-to-lecture navigation, correct synthetic answer advancing from Actual positives to Predicted positives, roadmap updates, Personalize, light/midnight, Chat suggestions, document rendering and mobile panel navigation. Backend fixture tests cover the wider journey and remediation logic. **Not independently browser verified:** complete four-sub-concept and whole-concept traversal, incorrect/assisted UI return, tablet landscape layout, production auth/session/CSRF, real Person 1 checkpoint, rights-checked source or actual AI tutor. Do not claim those as live behavior.

## Launch and inspection

From the repository root on Windows, with `.venv` and frontend `node_modules` already installed and ports 3021/3070 free:

```powershell
.\scripts\start-personalization-preview.ps1
```

Open `http://127.0.0.1:3021/student/courses`, choose the synthetic CET351 card, then its sample lecture. Direct URL: `http://127.0.0.1:3021/student/courses/fixture-classification/lectures/sample`. Activity Lab remains at `http://127.0.0.1:3070/`; workspace at `/workspace`. The launcher uses the deterministic fixture, loopback addresses and `NEXT_PUBLIC_API_MODE=demo`. It checks ports and dependency presence, then opens two PowerShell service windows; close those windows to stop the preview. Do not use real provider credentials for this workflow.

## Remaining Person 2 milestones

1. Review this structural checkpoint with the Student Portal/tablet owner; tune tablet, accessibility and visual details without changing academic policy.
2. Agree the authenticated experience projection and stable component slots with Person 3, and Person 1's question/delivery/outcome binding.
3. Obtain an approved released objective, exact source/display/model rights, reviewed activity configuration and instructor approval before a live slice.
4. Coordinate additive immutable content and private experience persistence, erasure, job authority and migration ordering under the database ownership plan.
5. After those gates, perform Phase 7B real integration and only then consider advanced Phase 8C generation lifecycle work.
