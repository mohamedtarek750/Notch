# Live interactive teaching — local handover

## Checkpoint and scope

- Frontend milestone checkpoint: `bf3fb09` on `codex/interactive-teacher`. No push, merge, deployment or hosted migration.
- This slice adds a learner-owned teaching session to the **existing** lecture learning route. The left roadmap, right Chat/Content tabs, and separate formal understanding check remain in place.
- The session calls the existing `tutor_answer` job with `purpose=official`, `structured=true`, `teaching=true` and a released objective. The engine remains stateless. No new model provider or retrieval pipeline was added.

## Local API contract

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| GET | `/api/v1/courses/{course_id}/learning/teaching?objective_id={id}` | Published objective | `{session: TeachingSession \| null}` |
| POST | `/api/v1/courses/{course_id}/learning/teaching` | `{objective_id, locale?, style?, detail?}` | Creates or resumes; `{session}` with `waiting` when an existing tutor job is pending |
| POST | `/api/v1/courses/{course_id}/learning/teaching/{session_id}/actions` | `{action: ask\|respond\|continue\|focus\|return\|interact, text?, index?, component_id?, value?}` | Updated `{session}`; tutor actions queue the existing job, focus saves position, slider interaction saves the value |

The frontend polls GET while `waiting`. A completed tutor job is validated by `job_result` and `check_tutor_result` before its answer or canvas is saved. Teaching output has an explicit strategy (`direct`, `step_by_step`, `worked_example`, `inquiry`, `predict_explain`, `experiment` or `socratic`), next action, informal question and nullable version-2 canvas. The engine validates all canvas primitives and their evidence citations against the retrieved, authorized evidence before returning them. The backend independently checks the version, bounds and cited evidence; an invalid canvas falls back to the existing cited section flow or plain cited answer. Version 2 accepts at most six primitives: plots, node graphs, arrays, tables, matrices, expressions and sliders. Parameters, labels and interactions are bounded; unknown kinds, extra keys, uncited evidence, off-step slider values and invalid numbers are rejected. Expressions are rendered as text and never evaluated. Student and model text render as text, never HTML or executable code. The production renderer handles both canvas versions; its browser fixture remains development-only.

Teaching strategy selection is flexible rather than a fixed lesson sequence. The selected strategy and next action are persisted with the learner-owned session and exposed in the session response. Informal answers and slider changes are sent back through the same official tutor job with bounded prior turns, the current focus, and the changed control/canvas state. Personal presentation style is retained separately from the teacher's adaptive strategy. Neither informal responses nor interactions create assessment evidence or alter mastery.

## Delivery policy and academic boundaries

- Only an active enrolled learner with active consent may start or resume. The target must be in the current published graph. Protected exams block tutor access. Release and concept binding are checked for each queued job. Cited material must remain approved, published, current and allowed for model processing and excerpt display. Saved citations are rechecked directly against current source permissions on resume, so ordinary tutor-job payload purging does not invalidate saved teaching state.
- These sessions deliver **non-scored** explanations. No development ranking weights or fixture content-revision approvals are promoted to production. Published reusable academic content still uses its independent review route.
- Informal responses are passed to the tutor for interpretation, next-action choice and optional inquiry with prediction, manipulation and explanation. The service does not assert correctness, confirm prerequisite gaps, create `InteractionEvent` assessment evidence, or write `MasterySnapshot`. Only the existing formal check and approved Question Bank can affect mastery.
- Declared presentation style and detail go into the initial official tutor request. The presentation style is retained on the session independently of the adaptive strategy; no permanent preference is inferred or written.
- Teaching state is scoped to one learner, course, release and objective. Conversation turns, current canvas, plan and focus persist across days. Each new tutor job reconstructs at most six recent turns and 1,500 characters, treating prior text as data. The job's execution context and cached result may expire independently. `LearningPosition` still owns the route-level resume location. A release change invalidates the saved session for display.

## Migration and retention hold

`learning/0018_teaching_session.py` adds `nb_teaching_session` and extends the existing learner-erasure function. `learning/0019_teaching_presentation_style.py` adds the persisted presentation preference, separate from adaptive teaching strategy. These migrations are **local only**; no migration was applied to a hosted or local database.

The earlier 24-hour session expiry and resume gate were removed. No teaching-session deletion command exists. The existing tutor-job 24-hour purge covers temporary execution payloads/results; it does not erase the saved teaching conversation. **Production retention duration, archival, deletion triggers and privacy notice still need explicit owner approval before deployment.** This local implementation makes no claim that indefinite retention is approved.

## Verification and remaining work

- Frontend: 152 unit tests passed; type checking and the changed API-type ESLint check passed. The normal Turbopack build could not resolve the dependency junction in this worktree; the production webpack build passed.
- Engine: all 24 isolated engine tests passed, including teaching schema generation, strict canvas validation, authorization-bound citations, and malformed-output fallback. These tests use schema/unit fixtures and do not call a real model.
- Backend: 27 focused schema and teaching canvas tests passed, including versioned teaching job output, step-aligned slider interaction and interaction-state reconstruction. No PostgreSQL connection was used. A Django migration consistency command did not complete against the unavailable database, and no database-backed API tests or migrations were run.
- Browser: the existing development preview remains scripted and visibly labeled; it is **not** live AI verification.
- The Content PDF error in the preview is expected: `LectureDocument` loads the binary `/api/v1/.../document` URL directly, while the JSON preview adapter cannot intercept it and the preview has no API proxy. This does not prove a live PDF failure. The Next.js development overlay reports dynamic `generateMetadata` reading route params under Cache Components; the production build succeeds. Neither issue was changed in this slice.
- A genuine authenticated journey with an authorized published concept, real model answer, strategy adaptation to student responses, interactive slider response, resume, and formal mastery evidence remains unverified. A local or authorized hosted backend with migrations `0018` and `0019`, the current engine, and an approved test learner is required. Announce the model call before running it, per `AGENTS.md`.

## Local preview

From `Notch-Demo/frontend` with dependencies installed:

```powershell
$env:NEXT_PUBLIC_API_MODE='live'
$env:NEXT_PUBLIC_STUDENT_HOME_PREVIEW='1'
$env:NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW='1'
npm run dev -- --webpack -p 3006
```

Open `http://localhost:3006/student/courses/preview-functions/lectures/lecture-functions?concept=functions`. The preview adapter uses browser session storage for scripted leave-and-resume checks. Its responses are not course evidence or AI output.
