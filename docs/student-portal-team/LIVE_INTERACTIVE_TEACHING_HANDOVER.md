# Live interactive teaching — local handover

## Checkpoint and scope

- Frontend milestone checkpoint: `bf3fb09` on `codex/interactive-teacher`. No push, merge, deployment or hosted migration.
- This slice adds a learner-owned teaching session to the **existing** lecture learning route. The left roadmap, right Chat/Content tabs, and separate formal understanding check remain in place.
- The session calls the existing `tutor_answer` job with `purpose=official`, `structured=true` and a released objective. The engine remains stateless. No new model provider or retrieval pipeline was added.

## Local API contract

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| GET | `/api/v1/courses/{course_id}/learning/teaching?objective_id={id}` | Published objective | `{session: TeachingSession \| null}` |
| POST | `/api/v1/courses/{course_id}/learning/teaching` | `{objective_id, locale?, style?, detail?}` | Creates or resumes; `{session}` with `waiting` when an existing tutor job is pending |
| POST | `/api/v1/courses/{course_id}/learning/teaching/{session_id}/actions` | `{action: ask\|respond\|continue\|focus\|return\|interact, text?, index?, component_id?, value?}` | Updated `{session}`; tutor actions queue the existing job, focus saves position, slider interaction saves the value |

The frontend polls GET while `waiting`. A completed tutor job is validated by `job_result` and `check_tutor_result` before its sections become canvas nodes. `canvas` version 1 is `cited_step_flow`: at most eight cited text nodes, sequential edges, and a focus index. Version 2 `composable` accepts at most six cited primitives: plots, node graphs, arrays, tables, matrices, expressions and sliders. Parameters and interaction values are bounded; unknown kinds, extra keys, uncited evidence and invalid numbers are rejected. Plain cited tutor text remains readable when no structured canvas is returned. Student and model text render as text, never HTML or executable code. **The current engine result schema has not been extended to emit version 2 canvases, so backend-generated diagrams remain an integration requirement.** The production frontend renderer and validator are ready; the browser fixture exercises them only in development.

## Delivery policy and academic boundaries

- Only an active enrolled learner with active consent may start or resume. The target must be in the current published graph. Protected exams block tutor access. Release and concept binding are checked for each queued job. Cited material must remain approved, published, current and allowed for model processing and excerpt display. Saved citations are rechecked directly against current source permissions on resume, so ordinary tutor-job payload purging does not invalidate saved teaching state.
- These sessions deliver **non-scored** explanations. No development ranking weights or fixture content-revision approvals are promoted to production. Published reusable academic content still uses its independent review route.
- Informal responses are passed to the tutor for interpretation, next-action choice and optional inquiry with prediction, manipulation and explanation. The service does not assert correctness, confirm prerequisite gaps, create `InteractionEvent` assessment evidence, or write `MasterySnapshot`. Only the existing formal check and approved Question Bank can affect mastery.
- Declared presentation style and detail go into the initial official tutor request. The session can request inquiry in the prompt while mapping it to the engine's supported `default` style; no permanent preference is inferred or written.
- Teaching state is scoped to one learner, course, release and objective. Conversation turns, current canvas, plan and focus persist across days. Each new tutor job reconstructs at most six recent turns and 1,500 characters, treating prior text as data. The job's execution context and cached result may expire independently. `LearningPosition` still owns the route-level resume location. A release change invalidates the saved session for display.

## Migration and retention hold

`learning/0018_teaching_session.py` adds `nb_teaching_session` and extends the existing learner-erasure function. It is **local only**. The model and migration comparison reports no pending model changes; no migration was applied to a hosted or local database.

The earlier 24-hour session expiry and resume gate were removed. No teaching-session deletion command exists. The existing tutor-job 24-hour purge covers temporary execution payloads/results; it does not erase the saved teaching conversation. **Production retention duration, archival, deletion triggers and privacy notice still need explicit owner approval before deployment.** This local implementation makes no claim that indefinite retention is approved.

## Verification and remaining work

- Frontend: 151 unit tests passed; type checking, changed-file ESLint, and production build with Next.js webpack passed. The normal Turbopack build cannot resolve the dependency junction in this isolated worktree.
- Backend: Django system check passed; in-memory migration comparison returned `{}`; two pure canvas contract tests passed. Database-backed API tests and applying `0018` were unavailable because this environment has no running local database or Docker command.
- Browser: the actual lecture route was checked with the explicit development preview flags. Start, canvas focus, informal response, scripted strategy change, conversation view, and formal-check navigation were exercised. The scripted preview is visibly labeled and disabled in production. It is **not** live AI verification.
- The engine directory was omitted by this sparse worktree and could not be fetched over the terminal network. The latest `tutor_answer` result schema was checked through the connected repository; an engine-level integration run remains required.
- A genuine authenticated journey with an authorized published concept, real model answer, incorrect-response adaptation, resume, and formal mastery evidence remains unverified. A local or authorized hosted backend with migration `0018`, the current engine, and an approved test learner is required. Announce the model call before running it, per `AGENTS.md`.
- The Content PDF error in the preview is expected: `LectureDocument` loads the binary `/api/v1/.../document` URL directly, while the JSON preview adapter cannot intercept it and the preview has no API proxy. This does not prove a live PDF failure. The Next.js development overlay reports dynamic `generateMetadata` reading route params under Cache Components; the production build succeeds. Neither issue was changed in this slice.
- Additional versioned renderers for plots, arrays, expressions, matrices and sliders need validated contracts and grounded configuration input. This slice deliberately ships the first functional node/step-flow renderer rather than unapproved academic configurations.

## Local preview

From `Notch-Demo/frontend` with dependencies installed:

```powershell
$env:NEXT_PUBLIC_API_MODE='live'
$env:NEXT_PUBLIC_STUDENT_HOME_PREVIEW='1'
$env:NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW='1'
npm run dev -- --webpack -p 3006
```

Open `http://localhost:3006/student/courses/preview-functions/lectures/lecture-functions?concept=functions`. The preview adapter uses browser session storage for scripted leave-and-resume checks. Its responses are not course evidence or AI output.
