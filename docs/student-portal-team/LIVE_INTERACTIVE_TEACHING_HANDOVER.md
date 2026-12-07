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

Version-2 canvases may declare bounded numeric variables and bindings for expressions, plots, tables and highlighting. The same pure validator recalculates dependent components immediately in the browser; the committed slider value is then saved by the teaching action API as a learner-owned, non-scored interaction turn. That interaction does not itself call a model. The next tutor request includes a bounded summary of the observed canvas state and the recent interaction, so the existing `tutor_answer` worker can interpret it and choose the following teaching action.

Teaching strategy selection is flexible rather than a fixed lesson sequence. The selected strategy and next action are persisted with the learner-owned session and exposed in the session response. Informal answers and slider changes are sent back through the same official tutor job with bounded prior turns, the current focus, and the changed control/canvas state. Personal presentation style is retained separately from the teacher's adaptive strategy. Neither informal responses nor interactions create assessment evidence or alter mastery.

## Delivery policy and academic boundaries

- Only an active enrolled learner with active consent may start or resume. The target must be in the current published graph. Protected exams block tutor access. Release and concept binding are checked for each queued job. Cited material must remain approved, published, current and allowed for model processing and excerpt display. Saved citations are rechecked directly against current source permissions on resume, so ordinary tutor-job payload purging does not invalidate saved teaching state.
- These sessions deliver **non-scored** explanations. No development ranking weights or fixture content-revision approvals are promoted to production. Published reusable academic content still uses its independent review route.
- Informal responses are passed to the tutor for interpretation, next-action choice and optional inquiry with prediction, manipulation and explanation. The service does not assert correctness, confirm prerequisite gaps, create `InteractionEvent` assessment evidence, or write `MasterySnapshot`. Only the existing formal check and approved Question Bank can affect mastery.
- Declared presentation style and detail go into the initial official tutor request. The presentation style is retained on the session independently of the adaptive strategy; no permanent preference is inferred or written.
- Teaching state is scoped to one learner, course, release and objective. Conversation turns, current canvas, plan and focus persist across days. Each new tutor job reconstructs at most six recent turns and 1,500 characters, treating prior text as data. The job's execution context and cached result may expire independently. `LearningPosition` still owns the route-level resume location. A release change invalidates the saved session for display.

## Migration and retention hold

`learning/0018_teaching_session.py` adds `nb_teaching_session` and extends the existing learner-erasure function. `learning/0019_teaching_presentation_style.py` adds the persisted presentation preference, separate from adaptive teaching strategy. The local `0020_teaching_session_continuity.py` adds the persisted locale, detail and pending informal question needed after resume. These migrations are **local only**; no migration was applied to a hosted or local database.

The proposed native test setup uses a new PostgreSQL 18 cluster on localhost port 5548 and a new `notch_interactive_teacher` database. It remains deferred. Django connects as `${POSTGRES_USER}_app` (with `POSTGRES_USER=adaptive_user`, this is `adaptive_user_app`), while the engine needs a separate `notch_engine` role via `ENGINE_DATABASE_URL`. Creating only `adaptive_user` would not satisfy Django's role requirement. Create `notch_engine` before migrations so the jobs migration can grant its restricted table permissions; verify those grants after migration. Do not point either process at an existing or hosted database. No credentials are recorded here.

**Retention (owner decision, 2026-12-07): a teaching conversation is kept for its course's academic term.** `apps.learning.teaching.purge_ended_terms` deletes every saved session of a course whose term (`nb_course_term` → `nb_academic_term.ends_on`) has ended. It runs at every server start (`manage.py purge_teaching_sessions`, called from `deploy/railway/start.sh`) and before a learner reads or starts a session, so an expired conversation is never shown between restarts. Learner erasure also deletes the sessions. The existing tutor-job 24-hour purge still covers temporary execution payloads and results. Archival and the wording of the privacy notice remain open.

## Verification and remaining work

- Frontend: 152 unit tests passed. The preview fixture and direct frontend calculation confirm that moving one input from 3 to 5 changes the dependent plot and table from 6 to 10 without a model request; the same pure calculation is used by the production renderer. Type checking, changed-file ESLint and the production webpack build passed after the review fix.
- Engine: 26 isolated engine tests passed, including teaching schema generation, strict canvas validation, bounded shared-variable propagation and malformed-output fallback. These tests use schema/unit fixtures and do not call a real model.
- Backend: 30 focused schema and teaching canvas tests passed, including versioned teaching job output, step-aligned slider interaction and interaction-state reconstruction. The migration autodetector reported no model changes and Django's system check passed without a database. No PostgreSQL connection, database-backed API test or migration application was performed.
- Browser: the existing development preview remains scripted and visibly labeled; it is **not** live AI verification.
- The Content PDF error in the preview is expected: `LectureDocument` loads the binary `/api/v1/.../document` URL directly, while the JSON preview adapter cannot intercept it and the preview has no API proxy. This does not prove a live PDF failure. The Next.js development overlay reports dynamic `generateMetadata` reading route params under Cache Components; the production build succeeds. Neither issue was changed in this slice.
- A genuine authenticated journey with an authorized published concept, real model answer, strategy adaptation to student responses, interactive slider response, resume, and formal mastery evidence remains unverified. A new authorized local test database with migrations `0018`–`0020`, the current engine, and an approved test learner is required. Announce the model call before running it, per `AGENTS.md`.

## Local preview

From `Notch-Demo/frontend` with dependencies installed:

```powershell
$env:NEXT_PUBLIC_API_MODE='live'
$env:NEXT_PUBLIC_STUDENT_HOME_PREVIEW='1'
$env:NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW='1'
npm run dev -- --webpack -p 3006
```

Open `http://localhost:3006/student/courses/preview-functions/lectures/lecture-functions?concept=functions`. The preview adapter uses browser session storage for scripted leave-and-resume checks. Its responses are not course evidence or AI output.
