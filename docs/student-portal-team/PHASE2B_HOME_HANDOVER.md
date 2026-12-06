# Phase 2B Student Home handover

## Status and boundaries

Phase 2A and Phase 2B are approved for a local implementation checkpoint on `codex/student-onboarding-phase1`, preserving the existing Phase 1 checkpoint. Database integration and later-phase dependencies remain pending. No hosted database was contacted and no migration was applied.

The Home continues to use the approved Phase 2A design and the existing development-only preview. Preview responses require development mode and `NEXT_PUBLIC_STUDENT_HOME_PREVIEW=1`; an optional `NEXT_PUBLIC_STUDENT_HOME_PREVIEW_STATE=insufficient-evidence` selects the no-assessment screenshot fixture. Production does not receive preview responses or silently fall back to sample data.

## Completion policy and shared planner

- In-platform practice recommendations cannot be self-reported complete. The self-report route and controls are absent. Independent-study self-report remains unavailable until an explicitly eligible independent-study activity is implemented.
- A submitted answer remains interaction evidence; it does not complete a weekly practice recommendation. The current delivery contract has no activity-level completion event, and one answer is not defined as completion of a whole activity. No historical answer is allowed to complete a new recommendation.
- Home and Dashboard both read `adaptive_items` from the same authorized `GET /me/planner` response. The Dashboard now renders those same plan rows instead of deriving another recommendation list.
- Generation reuses `recommendation_for_course` from the existing learning policy and persists practice recommendations only when a published release and fresh practice family are available. Recommendation IDs are stable database row IDs. Reconciliation locks the learner, is idempotent for the current week/release, expires prior-week active rows, and supersedes rows when the published release changes; the partial unique constraint permits at most one active row per learner/course.
- Current supported destination scope is practice only. Diagnostic, remediation, retention, and session-resume destinations are intentionally not fabricated. Academic planner activities remain separate and instructor-owned.
- There is no `completed` plan status. Recommendations remain active until week rollover or release supersession; completion preservation cannot be inferred without an approved activity-level event contract.

## Mastery aggregation and authorization

For each active learner enrollment with a current published graph, the API counts each `(course_id, concept_id)` once. The mastery value is the unweighted arithmetic mean of the existing operational numeric `p_mastery` estimate (`CourseGraph.state` / `derive_objective`) for concepts whose evidence band is not `not_assessed`. A concept with some evidence but still in the `insufficient_evidence` band contributes its numeric estimate; a concept with no assessment does not. Parent and sub-concepts are separate concepts and use their own direct evidence. No evidence band is converted to a percentage.

The mastery value is `null` when no concept is assessed. Coverage is `assessed concepts / all concepts` in current published graphs (or `null` when the denominator is zero). The mastered count is independently the number of concepts in the approved `mastered` evidence band; it is not derived from the numeric mean. Unpublished courses contribute no concepts. The view is restricted to active students and their own active `RefCourseAccess` enrollments.

## Streak and academic term

The backend owns streak calculation. A qualifying Cairo calendar date is derived from server `received_at` for any persisted `answer_submitted`, `hint_requested`, or `explanation_shown` event belonging to the learner's active enrollments. This includes answers recorded in currently supported delivery contexts; warnings and page views do not qualify. The current streak counts consecutive dates ending today, or yesterday when there is no event today.

Activity-level completion events for academic assignments, independent study, and later learning phases (diagnostic/remediation/retention/session-resume completion) are not available, so those categories cannot qualify by completion. Their completion must not be inferred from page views, session end, or an answer unrelated to an activity-level contract. A persisted answer, hint, or explanation still qualifies as an interaction-based streak event.

Home shows a semester only when enrolled courses resolve to exactly one unique current academic-term ID. Missing or conflicting current-term information is hidden; the UI does not choose a term arbitrarily.

## Migration and database handover

`learning.0015_weekly_adaptive_plan` remains unapplied and depends on `accounts.0007_preference_onboarding` and `learning.0014_scope_miss_reason`. Static review found its `AdaptivePlanItem` fields, three status choices, `PROTECT` learner FK, learner/week index, status check constraint, and partial unique active learner/course constraint aligned with the model. The forward erasure SQL deletes `nb_adaptive_plan_item` before interaction events and learner-owned rows; reverse SQL restores the pre-plan erasure function. No Django migration-state command was run because it may connect to the configured database.

Still pending in an approved disposable PostgreSQL integration environment:

- All 1,317 tests marked `django_db`, including the planner lifecycle/authorization/release-rollover tests and the added answer, streak, aggregation, historical-event, and learner-erasure assertions.
- Applying and reversing `learning.0015_weekly_adaptive_plan`, validating its constraints and indexes, and exercising the learner-erasure function with the new table.
- The complete Django suite and any live API integration checks.

The full database-independent suite was run. Its SQL-occurrence pin test was not changed or weakened; it still fails on pre-existing mismatches in `accounts/onboarding.py`, `learning/tests/test_d43_events.py`, `knowledge/tests/test_auto.py`, and `jobs/tests/test_engine_kinds.py`.

## Frontend verification and screenshots

- `/student` direct-load verification found the Next.js instant-navigation segment warning for `frontend/app/student/page.tsx`; its page-level `export const instant = false` is the documented opt-out. The separate `/student/dashboard` and `/student/roadmap` routes also emitted their own warnings during link prefetch; they were not changed as part of this Home correction.
- Screenshots use the existing development-only preview and are stored beside this handover:
  - [English desktop, 1440 × 900](./home-screenshots/phase2b-home-english-desktop.png)
  - [English mobile, 390 × 844](./home-screenshots/phase2b-home-english-mobile.png)
  - [Arabic RTL, 1440 × 900](./home-screenshots/phase2b-home-arabic-rtl.png)
  - [Insufficient evidence, 1440 × 900](./home-screenshots/phase2b-home-insufficient-evidence.png)

## Verification results

- Frontend typecheck: passed.
- Frontend unit tests: 126 passed.
- Production build with `NEXT_PUBLIC_API_MODE=live`: passed; `/student` was included in the generated route table.
- ESLint on changed frontend files: passed.
- Database-independent Python suite: 257 passed, 1 failed, 1,317 database-marked tests deselected. The sole failure is the existing SQL-occurrence pin test above; its expectations were not edited.
- `git diff --check`: passed (Git emitted only existing line-ending conversion warnings).
- Database-backed behavior, migration execution, hosted integration, and the other student-route instant-navigation warnings remain unverified or out of this Home scope.

## Checkpoint scope

This checkpoint includes only related Phase 2A and Phase 2B Student Home, planner, mastery/streak, API contract, focused tests, handover, and screenshot deliverables. Exclude unrelated work and the generated `.next-build-phase2b/` directory. The checkpoint is local only; do not push, merge, or deploy. Do not start Phase 3.
