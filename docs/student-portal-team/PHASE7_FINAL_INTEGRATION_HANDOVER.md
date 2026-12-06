# Phase 7 — Final integration and verification (checkpoint D)

## Status and scope

Phase 7 adds no feature. It verifies that Phases 4–6 work together as one student journey, checks the student portal against the instructor and admin governance it depends on, and records what is verified, what is verified only with sample data in the browser, and what is still open.

Changes in this checkpoint:

- New `apps/learning/tests/test_student_journey.py`: three end-to-end API tests (the normal path, the adaptive path and isolation between two students).
- One display fix found during browser verification: the y-axis of the two Dashboard charts clipped three-digit values ("120" showed as "20") because of a negative left margin. `features/student/dashboard/analytics.tsx` now uses `left: 0` and an axis width of 40.
- This handover and `phase7-screenshots/`.

No model, migration, endpoint or academic rule changed in Phase 7.

## Branch and commits

Branch `claude/student-portal-phase5`, based on `main` at `f16efaf` (PR #42). `main` had no newer commits when this checkpoint was made.

| Commit | Content |
| --- | --- |
| `b36f94b` | Phase 5: durable diagnosis, remediation and reassessment episodes (migration `learning/0016`) |
| `de0b5cc` | Phase 6: resume positions, session summary, dashboard gaps, preference settings (migration `learning/0017`) |
| Phase 7 commit | Journey tests, chart axis fix, this handover and screenshots |

## Full student journey (spec section 46)

The journey tests drive the public API as one student on a seeded course: T needs A and D, A needs B, and S is part of T. Approved questions, a published release, enrollment and consent are seeded the same way as in the existing learning-page tests.

| Steps | Normal path (`test_normal_path_without_a_prerequisite_intervention`) | Adaptive path (`test_adaptive_path_diagnosis_remediation_reassessment_return_and_resume`) |
| --- | --- | --- |
| 1–3 Login, onboarding, preferences | Questionnaire saved, completed, then edited from settings without reopening onboarding | Questionnaire completed |
| 5–8 Course, lecture, structure | Published structure read; no saved place yet | — |
| 9–10 Explanation, Personalize | An explanation is recorded from the student's own completed tutor job; **no mastery snapshot and no answer event are written** | — |
| 11–13 Understanding check, approved questions, Knowledge Tracing | Two answers to approved questions; only these add evidence | Prior independent answers make B weak (`significant` warning from readiness) |
| 14–16 Adaptive evaluation, diagnosis | Readiness says `proceed`; no episode is opened | Episode started for B, a wrong answer is evaluated, outcome `confirmed`, stage `remediating` |
| 17 Remediation | — | A remediation answer never decides the outcome on its own |
| 18–19 Reassessment, outcome | — | Reassessment answer; the outcome follows the shared evidence (`cleared` closes the episode, otherwise `not_cleared` keeps remediation open, then the student may exit) |
| 20 Return to the objective | — | Readiness and the next activity point back to the original objective or the remaining gap |
| 21–22 Leave and resume | Resume returns the same lecture, concept and `understanding_check` step | The saved place carries the open intervention while the check is open, and is cleared once it closes |
| 23 Session summary | No gaps; completion `not_recorded` with no policy; reading it writes no evidence | The confirmed gap appears in `unresolved_gaps` |
| 24–26 Dashboard, Roadmap, weekly plan | Dashboard overview shows no gap | Dashboard overview shows the gap as `confirmed` or `pending_reassessment` |

`test_another_student_cannot_see_or_resume_this_students_journey`: a second enrolled student sees no saved place and no gap that belongs to the first student, and gets 404 on the first student's episode. The episode itself is left unchanged.

Roadmap and weekly plan are unchanged since Phase 6. Their existing tests (`apps/courses/tests/test_roadmap.py` for the Roadmap; `apps/academics/tests/test_activities.py` and `apps/learning/tests/test_dashboard_analytics.py` for the planner and weekly plan) are part of the full suite below.

## Cross-portal integration (spec section 47)

Every item below is covered by existing tests in the full suite, which passes. The student portal reads only published, approved and enrolled data. It has no path that writes instructor or admin records.

| Check | Where it is verified |
| --- | --- |
| Account provisioning | `accounts/tests/test_accounts.py` (`test_provisioning_links_reference_and_hashes_password`, atomic provisioning), `test_review.py` |
| Enrollment changes | `administration/tests/test_admin_portal.py::test_enrollment_shows_in_student_and_instructor_portals_and_is_idempotent`, `test_academic_terms.py`, `courses/tests/test_student_portal.py` |
| Academic terms | `administration/tests/test_academic_terms.py`, `test_admin_portal.py::test_terms_one_current_and_archive_rules` |
| Material publication | `staff` and `jobs` tests (D34–D36); only current, approved material versions are shown to students (`test_continuity.py` withdrawn-session case) |
| Concept approval and publication | `knowledge/tests/test_auto.py`, `test_hierarchy.py`; `learning/tests/test_api.py::test_graph_release_without_published_timestamp_is_not_visible` |
| Confidence thresholds | `knowledge/tests/test_auto.py::test_threshold_review_and_failed_scoring_control_concepts_and_links`; `learning/tests/test_personalization_phase3.py::test_confidence_never_grants_approval` |
| Question approval | `jobs/tests/test_engine_kinds.py::test_question_draft_writes_unapproved_drafts_and_django_rechecks_them`; student practice and diagnosis serve approved items only |
| Knowledge Model releases | `reference/tests/test_records.py` (release ordering and index); Phase 5 closes an open episode without an outcome when the release changes; Phase 6 marks a saved place from an older release |
| Course and session ordering | `staff/tests/test_lecture_order.py`, `courses/tests/test_student_portal.py::test_learning_sessions_use_instructor_order_and_put_unordered_last` |
| Student authorization | Permission matrix in `accounts/tests/test_accounts.py`; the isolation tests in Phases 5–7 |
| Tutor restrictions | `jobs/tests/test_engine_kinds.py::test_official_tutor_runs_with_current_consent_and_release`; `learning/tests/test_d43_events.py::test_official_tutor_result_requires_current_release_and_citation_rights` |
| Official assessments and grades | `academics/tests/test_activities.py::test_activities_are_official_records_not_learning_data`. No gradebook exists in the backend, so the Dashboard shows an honest "not available" state. Adaptive practice never writes an official grade. |

## The SQL-occurrence pin test

`apps/reference/tests/test_no_raw_sql.py::test_every_occurrence_is_pinned` failed in the Phase 2B and Phase 3 handovers. What we found:

- The failure was caused by new matches the allowlist did not yet record. It was not a real raw-SQL regression.
- `accounts/onboarding.py`: three validation messages that start with the word "Select" ("Select a valid option."). These are a false positive of the SQL pattern, not SQL.
- `learning/tests/test_d43_events.py`, `knowledge/tests/test_auto.py`, `jobs/tests/test_engine_kinds.py`: new test-only statements that seed engine-owned rows or hold an advisory lock from a second connection.

Commit `91317ae` updated only these allowlist entries, each with its reason, as the test's own docstring requires. The matching logic and the "any added or removed occurrence fails" rule were not changed. Phases 4–7 add no raw SQL, `.raw(` or `cursor()` to production code. The test passes now (2 passed).

## Database and migrations (spec section 48)

| Migration | Table | Documented in |
| --- | --- | --- |
| `learning/0016_diagnosis_episode` | `nb_diagnosis_episode` | Phase 5 handover |
| `learning/0017_learning_position` | `nb_learning_position` (also replaces the learner-erasure function to include it) | Phase 6 handover |

Both migrations are additive and depend linearly on `learning/0015` and `accounts/0007`. `makemigrations --check` reports no changes. They were applied only to the isolated test database. **They have not been applied to the hosted Neon database.** Merging to `main` starts a Railway deployment, which applies them at startup. Merging therefore needs the owner's explicit approval.

## Test results

| Check | Result |
| --- | --- |
| Backend full suite (Docker, local isolated Postgres) | **1618 passed, 20 skipped**, 0 failed |
| New journey tests | 3 passed |
| SQL-occurrence pin test | 2 passed |
| `makemigrations --check` | No changes detected |
| `ruff check` on the new test file | Clean |
| Frontend `tsc --noEmit` | Clean |
| Frontend unit tests (`npm test`) | 149 passed, 0 failed |
| Frontend production build (`npm run build`) | Succeeded |
| ESLint on the 27 frontend files changed by this branch | 2 errors in `features/student/live/onboarding.tsx` (unescaped `'`). Both exist unchanged on `main` and were not introduced here. |

The skipped tests are the existing ones that need services absent from this environment. Their number is unchanged.

## Browser verification

Screenshots in `phase7-screenshots/` were taken from a local build of this branch reading the hosted API with the demo student. Every non-GET request was intercepted (one position save and one prerequisite-warning event), so nothing was written to the hosted service and no AI model was called.

The hosted API does not have the Phase 5–6 endpoints yet. Calls to `learning/position` were answered with an empty response, and a missing `gaps` field in the overview was set to `[]`. All other data is live.

- `dashboard-planner.png`, `dashboard-planner-mobile.png`: Academic Planner.
- `dashboard-analytics.png` (dark) and `dashboard-analytics-light.png` (light): learning analytics, learning gaps (empty prerequisite-gap state with a live "developing" concept) and the official grades unavailable state. These were taken after the axis fix.
- `roadmap.png`, `roadmap-mobile.png`: the academic Roadmap.
- `course-overview.png`: course overview.
- `lecture-normal-path.png`: a lecture page on the live course. Its prerequisite notice comes from the deployed (pre-Phase 5) readiness service.

Phase 4–6 screenshots, including Arabic RTL and the intervention states, remain in their own folders.

**Preview versus live:**

- Live verified: Phases 1–4 screens and the Phase 4 structured explanation.
- Verified with automated tests and sample browser data: the Phase 5 episode screens and the Phase 6 resume, summary and gaps.
- These become live verified only after the merge and deployment.

## Not verified

- The journey on the hosted service end to end. Phases 5–6 are not deployed, and applying their migrations needs approval.
- Real AI explanation quality in Arabic and for the longer styles. Each live model call needs the owner's approval.
- Screen-reader and full keyboard walkthroughs. Focus states and labels were checked by reading the code and by unit tests, not with assistive technology.
- Behaviour under concurrent use by many students.

## Unresolved academic decisions (unchanged)

- Approved evidence thresholds and the diagnosis policy (`d43-provisional-1` is conservative and configurable).
- A session completion policy (the summary reports `not_recorded`).
- A retention review policy.
- An official gradebook integration.
- Any change to the Knowledge Tracing algorithm (none was made).

## Recommended next action

1. Review the pull request from `claude/student-portal-phase5` to `main`.
2. With the owner's explicit approval, merge it. Railway then applies `learning/0016` and `learning/0017` to the hosted database.
3. After deployment, repeat the Phase 5–6 browser checks against the live service.
