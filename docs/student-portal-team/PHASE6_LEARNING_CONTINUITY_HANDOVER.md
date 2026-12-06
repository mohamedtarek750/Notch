# Phase 6: Learning Continuity, Dashboard and Roadmap Handover (Checkpoint C)

## Status and scope

Phase 6 was implemented on `claude/student-portal-phase5`, on top of the Phase 5 commit. It adds durable **resume positions**, an **evidence-based session summary**, prerequisite **gaps from diagnosis checks** on the Dashboard, an explicit **official-grades unavailable** state, and **settings for the onboarding preferences**. It reuses the existing structure, readiness, Knowledge Tracing, dashboard, planner and onboarding APIs; nothing is recalculated in parallel.

One additive migration is included: `learning/0017_learning_position` creates `nb_learning_position`. It also replaces the learner-erasure function so that it deletes this table's rows; the reverse restores the Phase 2 function. It has **not** been applied to any shared environment by this work.

## What existed and what changed

| Area | Before | Phase 6 |
|---|---|---|
| Resume | `/me/courses` returned `resume: null`; no saved position existed (Phase 3 handover) | A narrow `LearningPosition` per learner and session; `resume` on `/me/courses`; Resume on Home, My Courses, Course Overview and session cards |
| Session end | Roadmap position only ("position, not completion") | Session summary from persisted evidence and checks; completion is **not recorded** because no completion policy is approved |
| Dashboard gaps | Developing concepts only, behind `?focus=gaps` | Developing concepts plus suspected, confirmed and pending-reassessment prerequisite gaps from Phase 5 episodes, each with its own label, explanation and destination; shown on the Analytics tab |
| Official grades | Course page said grades were unavailable | Dashboard also states it explicitly; mastery is never shown as a grade |
| Preferences | `st18` edited one legacy field (`presentation`) | `st18` edits all seven onboarding answers through the existing `PUT /me/onboarding`; reachable from the account menu; onboarding is not repeated |
| Lesson defaults | Level of detail and explanation language always started at "standard" and "interface language" | Defaults come from the saved answers; Personalize stays a temporary, per-lesson override |
| Roadmap | Course, lecture, concept and sub-concept drill-down, search, legend, filters, focus, relation types, gaps from readiness | Unchanged. Its gaps come from readiness, which Phase 5 made episode-based |
| Weekly plan | Stable rows, one active row per course, release supersession (Phase 2B) | Unchanged; no regeneration on refresh |

## Resume positions

`LearningPosition` (`nb_learning_position`) stores: learner, course, release seen, session key, concept, the top-level concept it was opened under (for a shared sub-concept), the step (`explanation` or `understanding_check`) and the time. There is one row per learner and session. It holds **no academic evidence**: no mastery, no answers, no outcomes.

- `PUT /courses/{id}/learning/position` `{lecture_key, concept_id, via_concept_id?, step?}` requires an active student, active consent, and a concept that the session teaches in the **current published release**. Anything else returns 404, and unknown fields return 400. The learning page saves the place when the learner moves; a failed save never blocks learning.
- `GET /courses/{id}/learning/position` returns `{resume, sessions}`. Every saved place is **re-validated when read**:
  - `available`: `href` to the same session, concept and step, plus `release_changed` and any open intervention (the Phase 5 episode for that concept, which the learning page resumes automatically).
  - `unavailable` with `reason` = `not_published`, `session_unavailable` or `concept_unavailable`, and a `fallback_href` (the course or the session). The UI explains that the previous activity is unavailable and never opens another goal in its place.
- `/me/courses` fills `resume` the same way. Recent practice is still shown separately as information and is never used as a resume cursor.

The assessment attempt itself is not stored in the position. An understanding check resumes on the check step, and the practice bank issues the next unseen approved item. The intervention state comes from the episode, not from the position.

## Session summary

`GET /courses/{id}/learning/sessions/{key}/summary` returns, for every concept the session teaches (each counted once):

- `covered`: an explanation was shown, a hint was requested or an answer was given;
- `assessed`, `mastered` and `not_assessed`: the existing evidence bands;
- `unresolved_gaps`: the latest episode per target and prerequisite that confirmed a gap that no reassessment cleared;
- `pending_reassessment`: those still in remediation or reassessment;
- `recommended_actions`: continue the check, review the prerequisite, practise developing concepts, check understanding of unassessed ones;
- `completion: {status: "not_recorded", policy: null}`.

Reaching the last step offers the summary ("Session summary →"), and the roadmap and the session cards link to it (`?view=summary`). The learner can return to the session or continue learning from the summary.

## Dashboard

- **Learning gaps** (`GET /me/learning/overview`, `courses[].gaps`): one row per episode on the current release, the latest per target and prerequisite. `suspected` means a check is still collecting evidence. `pending_reassessment` means confirmed and in review or re-check. `confirmed` means confirmed and the learner left before a re-check cleared it. Cleared and inconclusive checks are not listed, and unassessed concepts never appear. Amber states and the rose "confirmed" state each have a text label and an icon, so colour is never the only distinction.
- **Official grades**: no student gradebook contract exists (the instructor coursework screens are design-only). The Dashboard and the course Grades tab state this. A missing grade is not shown as zero.
- **Retention reviews**: not scheduled, because no review policy is approved. The page says so.
- The existing Learning Overview, Performance (actual weekly history only) and Academic Planner sections are unchanged.

## Preferences

`/student/st18` (account menu → "Learning preferences") edits the seven onboarding answers. For a completed questionnaire, `PUT /me/onboarding` now validates the merged answers as complete, so they cannot be emptied, and updates the directly compatible lesson preferences (`lesson_language`, `presentation`) from the answers the student changed. Learning history and mastery are not touched. The UI language and the in-lesson Personalize menu stay separate.

## Tests

| Suite | Result |
|---|---|
| Backend full suite | 1615 passed, 20 skipped (Phase 5 baseline 1603 + 12 new) |
| New `apps/learning/tests/test_continuity.py` (11) | resume latest place with step and via; one place per session; only published places saved; no events or snapshots written; consent required; removed concept and withdrawn session explained with fallbacks; older release flagged; interrupted check included and cleared after exit; privacy; summary from evidence only and never complete; gaps and pending reassessment; dashboard gaps only from checks; erasure |
| `apps/accounts/tests/test_accounts.py` | new settings test (edit completed answers, projection, cannot empty) |
| Frontend `npm test` | 149 passed (new `tests/continuity.test.ts`) |
| Typecheck, ESLint on changed files, ruff on changed Python | clean (pre-existing lint errors in `onboarding.tsx` and import order in `accounts/api.py` are unchanged) |

## Browser verification

See `phase6-screenshots/`. They were taken from a local build of this branch that read the published CET351 course (real structure and evidence) from the hosted API as the demo student. **The new Phase 6 endpoints are not deployed, so the browser answered `position`, `summary`, the `resume` field and the overview `gaps` with sample values built from the real structure.** Every write (position saves, warnings) was intercepted, and nothing reached the hosted service.

- `home-resume.png`: Resume in the next-activity card, naming the interrupted prerequisite review.
- `course-overview-resume.png`, `course-sessions-resume.png`: Resume on the course page and on the session card, plus the summary link.
- `session-summary.png`: the summary, with "not marked complete".
- `resume-unavailable.png`: a removed concept, explained, with the session as fallback.
- `dashboard-gaps-grades-light.png`: gap states and the official-grades unavailable state (light theme).
- `preferences-settings-light.png`: the seven answers (light theme).
- `my-courses-resume-mobile.png`, `home-resume-arabic-mobile.png`: mobile, and Arabic right-to-left.

## Not verified

- The flows against deployed endpoints and the hosted database. This needs migrations 0016 and 0017 applied by the normal Railway deploy after the owner approves the merge.
- Previous-semester courses: My Courses stays limited to the verified current term (unchanged). Earlier courses appear on the Roadmap, but only an enrolled course is linked into learning (existing Roadmap ownership); no change was made.
- The onboarding question texts are English only, as in the existing onboarding screen, so the settings questions are not translated.
- Weekly-plan stability and duplicate prevention were not changed and were not re-tested beyond the existing planner tests.
