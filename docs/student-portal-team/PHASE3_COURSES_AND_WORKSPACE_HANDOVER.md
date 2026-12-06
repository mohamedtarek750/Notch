# Phase 3: Courses and Learning Workspace Handover

## Status and scope

Phase 3 course discovery and workspace integration was implemented on `codex/student-onboarding-phase1`, based on checkpoint `de07f53`. Phase 1 and Phase 2 work was preserved. No Phase 3 database migration was added or applied, and no hosted database was contacted.

The approved three-panel learning workspace was preserved. The supplied `NOTCH_Frontend_References.pdf` was not present in the checkout; visual comparison used the repository's [`learning_workspace_reference.webp`](../Notch_Student_Portal_Codex_Package/notch_student_portal/learning_workspace_reference.webp). The captured workspace retains its roadmap, learning/content, and chat panels.

The local [NOTCH Phase 3 palette demo](./phase3-screenshots/NOTCH_Phase3_Palette_Demo.html) is included as a design reference only; production pages continue to use the shared NOTCH theme tokens.

## Requirement coverage

| Requirement | Status and evidence |
|---|---|
| Current-semester course filtering | Implemented. `GET /me/courses` intersects the student's active enrollments with the tenant's single current `AcademicTerm` and each course's `CourseTerm`. The database constraint `nb_academic_term_one_current` prevents multiple current terms per tenant. A missing current term returns an empty list and is communicated without choosing a semester. |
| Historical/open-course exclusion | Implemented. The current-courses endpoint returns only the student's active enrollments associated with the current term; catalog and historical courses are not substituted. |
| Current-course cards and sorting | Implemented. Cards show course name/code, instructor, published session count, existing mastery progress, and recent learning activity when available. Sorting by course name, recent activity, or learning progress is deterministic; missing progress remains last. Loading, unavailable, empty-enrollment, and unconfirmed-term states are explicit. |
| Course overview and shared mastery | Implemented. The overview reads the existing learning overview/history endpoints and displays the shared course mastery estimate, assessment coverage, mastered count, evidence-band distribution, focus concepts, and history. Its next-step card uses the existing `/learning/next` policy response; no Home- or course-specific recommendation engine was added. |
| Mastery formula and eligibility | Verified in `apps.learning.dashboard.overall_summary`: for each published graph, count each `(course_id, concept_id)` once; average the existing numeric `CourseGraph.state(...)[\"p_mastery\"]` values only when the evidence band is not `not_assessed`; return `null` when there are no assessed concepts. Coverage is `assessed / all published-graph concepts` (or `null` for a zero denominator). Mastered count independently counts concepts in the `mastered` band. Parent and sub-concepts with distinct IDs count separately; duplicate occurrences of a concept count once. Unpublished graphs contribute nothing. No evidence band is converted to a percentage. |
| Session mastery | Implemented. Session groupings use the same published graph evidence and session membership derived from current instructor material pages. Shared concepts are not duplicated in the course aggregate. No session completion is inferred from position or mastery. |
| Lecture/lab/tutorial classification and order | Implemented. `session_type` comes from current instructor material metadata, with legacy/missing values treated as lectures. D46 `MaterialOrder.lecture_number` supplies `academic_order`; unnumbered sessions remain after numbered sessions in stable title/key order. |
| Published assessments and instructions | Implemented. The course view lists published course activities, filters by activity type, and reads published instructions. It does not create submissions, claim completion, or fabricate an assessment result. |
| Announcements | Preserved through the existing course-member announcements API and exposed as a course tab. The development preview returns an explicit 503 for this unsupported fixture route rather than inventing announcements or allowing a preview read to fall through to a remote API. |
| Grades and official submissions | Blocked by existing academic-service capability. The Grades tab explicitly says released grades and feedback are unavailable; missing grades are not treated as zero. There is no official student submission/gradebook persistence contract in the current system. |
| Resume behavior | Blocked by the existing learning-session contract. `/me/courses` returns `resume: null`; a recent interaction/session is informational only and is not used as a resume cursor. No resume destination is inferred from mastery or recent activity. |
| Workspace explanation and understanding-check steps | Implemented. The roadmap builds UI-only explanation/check steps from published concepts and sub-concepts; it adds no Knowledge Model nodes or backend activity contracts. Leaf concepts receive their own explanation and check, and concepts with sub-concepts also receive a whole-concept check. The active check occupies the center panel while explanation content is hidden. Previous, Continue, and direct roadmap navigation remain student-controlled; `learning_step=check` survives reload. Navigation position does not change mastery. |
| Academic authorization | Implemented at the view boundary using the authenticated active-student permission and that student's active `RefCourseAccess` rows. Learning summaries use the existing active-enrollment and published-release helpers. Database-backed authorization tests remain pending. |
| Insufficient evidence and empty enrollment | Implemented and browser-verified. A null mastery estimate, zero assessed coverage, and not-assessed counts are shown without fabricating zero mastery. An empty current-term enrollment has an explicit state and does not display prior courses as current. |
| Responsive, Arabic RTL, and theme behavior | Browser-verified. At a 390px mobile viewport, document and body scroll widths were both 390px. The Arabic workspace sets document direction to RTL. Updated screenshots cover dark and light themes; technical concept terminology remains English. |
| Production preview isolation | Verified by unit tests. Fixtures require development mode and the explicit preview flag; writes and AI requests are rejected, unsupported preview reads return 503, and production does not receive fixture responses. |

### Later-phase and instructor-side dependencies

- Valid session resume requires a durable, authorized objective/activity cursor and a lifecycle contract; it is not represented by the current `LearningSession` API.
- Diagnostic, remediation, retention, session-resume, personalization, and continuity destinations remain later learning-phase integrations. No destinations were fabricated and Phase 4 was not started.
- Official assessment submission requires an instructor-owned published activity contract, an authenticated/idempotent submission endpoint, and an authoritative status lifecycle. Grade display additionally requires released-grade/feedback data with student/course authorization and publication state. Those capabilities must integrate with the existing academic service rather than introducing a duplicate academic model.
- The PDF reference supplied in the earlier conversation could not be located locally. The checked-in workspace WEBP was used for visual comparison.

## Frontend routes and backend contracts

- `/student/courses` — current-term enrolled courses.
- `/student/courses/{courseId}/overview` — shared mastery and learning history.
- `/student/courses/{courseId}/materials` — instructor-published lectures, labs, and tutorials.
- `/student/courses/{courseId}/announcements` — existing published course-member announcements.
- `/student/courses/{courseId}/assessments` — published activities and instructions only.
- `/student/courses/{courseId}/grades` — explicit unavailable-grade state.
- `/student/courses/{courseId}/lectures/{sessionKey}` — existing learning workspace for instructor sessions, including labs.

`GET /me/courses` is backed by `StudentCoursesView` and returns the verified current term, current enrolled course cards, instructors, published session count, shared mastery summary, recent learning information, and a deliberately null resume field. Learning-structure responses include instructor `academic_order` and material `session_type`. Existing `/me/learning/overview`, `/me/learning/history`, published activity, announcement, and learning-structure endpoints are reused.

The workspace roadmap derives Explanation and Understanding check rows from the returned published graph in the frontend only. A check is selected through the `learning_step=check` URL state and uses the existing practice renderer; these navigation steps are not persisted as Knowledge Model nodes or treated as evidence of completion.

`docs/backend/openapi.yaml` documents the current-course response and ordering/session metadata. The OpenAPI document was parsed with the installed `js-yaml` package and assertions for the current-course response fields, null resume contract, session types, and nullable academic order passed.

## Database and migration handover

Phase 3 adds no model or migration. It reads existing tenant-scoped academic terms/course-term links, active `RefCourseAccess`, accounts, current instructor material versions/evidence chunks, D46 `MaterialOrder`, published course graphs, and persisted learning interaction events.

The combined Phase 2B/Phase 3 branch still requires the unapplied `learning.0015_weekly_adaptive_plan` migration for the existing adaptive weekly-plan foundation. It depends on `accounts.0007_preference_onboarding` and `learning.0014_scope_miss_reason`. Static review of that migration found its `AdaptivePlanItem` model state, learner `PROTECT` foreign key, learner/week index, status check, partial unique active learner/course constraint, and learner-erasure SQL aligned with the model and erasure path. No migration-state command or database connection was used in this continuation.

Pending in an approved disposable PostgreSQL integration environment:

- Apply and reverse `learning.0015_weekly_adaptive_plan`; verify constraints, indexes, authorization/RLS behavior, rollover/supersession, and learner erasure.
- Run all 1,318 tests marked `django_db`, including the new database-backed instructor-ordering regression test and existing planner/academic-term coverage.
- Add and run database-backed `/me/courses` integration tests for current-term filtering, historical-course exclusion, permission enforcement, and real ORM response serialization. Current tests cover the pure term-intersection helper and permission declaration, not the database-backed endpoint.
- Run the complete Django suite and live API integration checks against the approved integration database.
- Verify real instructor material metadata/order, published assessments/instructions, announcements, and current-term/enrollment data.
- Integrate official assessment submission and released grade/feedback only when the academic-service contracts are approved.

## Verification

- `npm run typecheck` — passed.
- `npm test` — 129 passed, 0 failed.
- Changed-file ESLint — passed.
- Production build with `NOTCH_NEXT_DIST_DIR='.next-build-phase3'` and `NEXT_PUBLIC_API_MODE='live'` — passed; `/student`, `/student/courses`, and the dynamic course route were present in the route table. The reported `/student` instant-navigation segment issue was not reproduced by the final build; the route-level `instant = false` opt-out is present on the student Home and courses pages.
- Database-independent backend suite, `.venv\Scripts\python.exe -m pytest -m "not django_db" -q` — 260 passed, 1 failed, 1,318 database-marked tests deselected. The sole failure is the existing unchanged `apps/reference/tests/test_no_raw_sql.py::test_every_occurrence_is_pinned`; its reported mismatches remain in `accounts/onboarding.py`, `learning/tests/test_d43_events.py`, `knowledge/tests/test_auto.py`, and `jobs/tests/test_engine_kinds.py`. The pin test was not modified or weakened.
- OpenAPI contract assertions — passed.
- Browser acceptance — 18 screenshots refreshed from the explicit development-only preview. Headless Playwright verified the check panel is visible while the explanation panel is hidden, the `learning_step=check` deep link survives reload, mobile document/body widths are 390px at a 390px viewport, Arabic `dir="rtl"`, and no duplicate-key warnings or uncaught page errors.
- `git diff --check` — passed. Git emitted line-ending conversion warnings for existing working files.
- Known development-only Next.js warnings remain: the dynamic course route's `generateMetadata()` reads async route params, and the shared brand icon has a width/height warning. The page renders and the production build passes; neither warning was changed as unrelated to Phase 3 functionality.
- No database-backed tests, hosted migration, hosted database, deployment, or live academic integration was exercised.

## Screenshots

Desktop captures are 1440 × 900 pixels; mobile captures are 390 × 844 pixels.

- [My Courses desktop](./phase3-screenshots/01-my-courses-desktop.png)
- [Course overview](./phase3-screenshots/02-course-overview.png)
- [Materials — Lectures](./phase3-screenshots/03-materials-lectures.png)
- [Materials — Labs](./phase3-screenshots/04-materials-labs.png)
- [Assessments](./phase3-screenshots/05-assessments.png)
- [Grades](./phase3-screenshots/06-grades.png)
- [Learning workspace — Lecture](./phase3-screenshots/07-learning-workspace-lecture.png)
- [Learning workspace — Lab](./phase3-screenshots/08-learning-workspace-lab.png)
- [Mobile workspace](./phase3-screenshots/09-mobile-workspace.png)
- [Arabic RTL workspace](./phase3-screenshots/10-arabic-rtl-workspace.png)
- [Insufficient-evidence state](./phase3-screenshots/11-insufficient-evidence.png) — unassessed concepts remain distinct and no recommendation is fabricated.
- [Empty enrollment state](./phase3-screenshots/12-empty-enrollment.png)
- [Unconfirmed current term](./phase3-screenshots/13-unconfirmed-term.png)
- [Courses unavailable](./phase3-screenshots/14-courses-unavailable.png)
- [Course overview — light theme](./phase3-screenshots/15-course-overview-light.png)
- [Learning workspace — light theme](./phase3-screenshots/16-learning-workspace-light.png)
- [Announcements unavailable](./phase3-screenshots/17-announcements-unavailable.png)
- [My Courses mobile](./phase3-screenshots/18-my-courses-mobile.png)

## Development-only preview

From `Notch-Demo/frontend`, start the explicit local preview with:

```powershell
$env:NEXT_PUBLIC_API_MODE = 'live'
$env:NEXT_PUBLIC_STUDENT_HOME_PREVIEW = '1'
$env:NOTCH_NEXT_DIST_DIR = '.next-preview-phase3'
npm run dev -- --port 3001
```

The preview displays a simulated-data notice, serves only its explicit fixtures, rejects writes/AI requests, and returns 503 for unsupported fixture reads. Do not use the preview flag in production.

## Changed files

- `Notch-Demo/frontend/.gitignore`
- `Notch-Demo/frontend/app/student/courses/[courseId]/[[...section]]/page.tsx`
- `Notch-Demo/frontend/app/student/courses/page.tsx`
- `Notch-Demo/frontend/components/layout/topbar.tsx`
- `Notch-Demo/frontend/features/student/portal/course.tsx`
- `Notch-Demo/frontend/features/student/portal/course-data.ts`
- `Notch-Demo/frontend/features/student/portal/course-tabs.tsx`
- `Notch-Demo/frontend/features/student/portal/courses.tsx`
- `Notch-Demo/frontend/features/student/portal/current-courses.tsx`
- `Notch-Demo/frontend/features/student/portal/learning/learning-steps.ts`
- `Notch-Demo/frontend/features/student/portal/learning/learning-page.tsx`
- `Notch-Demo/frontend/features/student/portal/learning/learning-page.module.css`
- `Notch-Demo/frontend/features/student/portal/learning/lesson-chat.tsx`
- `Notch-Demo/frontend/services/api-types.ts`
- `Notch-Demo/frontend/services/student-course-preview.ts`
- `Notch-Demo/frontend/services/student-home-preview.ts`
- `Notch-Demo/frontend/tests/api-client.test.ts`
- `Notch-Demo/frontend/tests/student-courses.test.ts`
- `Notch-Demo/frontend/tsconfig.json`
- `apps/courses/urls.py`
- `apps/courses/student_portal.py`
- `apps/courses/tests/test_student_portal.py`
- `apps/learning/learning_page.py`
- `apps/learning/lectures.py`
- `apps/learning/tests/test_academic_structure.py`
- `docs/backend/openapi.yaml`
- `docs/student-portal-team/PHASE3_COURSES_AND_WORKSPACE_HANDOVER.md`
- `docs/student-portal-team/phase3-screenshots/NOTCH_Phase3_Palette_Demo.html` (documented visual reference)
- `docs/student-portal-team/phase3-screenshots/` (18 linked PNGs)

- No Phase 3 migration file was added or modified.

## Pre-checkpoint Git status

The following is the implementation-verification snapshot before checkpoint staging; it is not the final post-commit status. The palette demo was preserved as a visual reference, not production UI.

Branch: `codex/student-onboarding-phase1`
HEAD at verification: `de07f53`

```text
## codex/student-onboarding-phase1
 M Notch-Demo/frontend/.gitignore
 M Notch-Demo/frontend/app/student/courses/[courseId]/[[...section]]/page.tsx
 M Notch-Demo/frontend/app/student/courses/page.tsx
 M Notch-Demo/frontend/components/layout/topbar.tsx
 M Notch-Demo/frontend/features/student/portal/course.tsx
 M Notch-Demo/frontend/features/student/portal/courses.tsx
 M Notch-Demo/frontend/features/student/portal/learning/learning-page.module.css
 M Notch-Demo/frontend/features/student/portal/learning/learning-page.tsx
 M Notch-Demo/frontend/features/student/portal/learning/lesson-chat.tsx
 M Notch-Demo/frontend/services/api-types.ts
 M Notch-Demo/frontend/services/student-home-preview.ts
 M Notch-Demo/frontend/tests/api-client.test.ts
 M Notch-Demo/frontend/tsconfig.json
 M apps/courses/urls.py
 M apps/learning/learning_page.py
 M apps/learning/lectures.py
 M apps/learning/tests/test_academic_structure.py
 M docs/backend/openapi.yaml
?? Notch-Demo/frontend/features/student/portal/course-data.ts
?? Notch-Demo/frontend/features/student/portal/course-tabs.tsx
?? Notch-Demo/frontend/features/student/portal/current-courses.tsx
?? Notch-Demo/frontend/features/student/portal/learning/learning-steps.ts
?? Notch-Demo/frontend/services/student-course-preview.ts
?? Notch-Demo/frontend/tests/student-courses.test.ts
?? apps/courses/student_portal.py
?? apps/courses/tests/test_student_portal.py
?? docs/student-portal-team/PHASE3_COURSES_AND_WORKSPACE_HANDOVER.md
?? docs/student-portal-team/phase3-screenshots/01-my-courses-desktop.png
?? docs/student-portal-team/phase3-screenshots/02-course-overview.png
?? docs/student-portal-team/phase3-screenshots/03-materials-lectures.png
?? docs/student-portal-team/phase3-screenshots/04-materials-labs.png
?? docs/student-portal-team/phase3-screenshots/05-assessments.png
?? docs/student-portal-team/phase3-screenshots/06-grades.png
?? docs/student-portal-team/phase3-screenshots/07-learning-workspace-lecture.png
?? docs/student-portal-team/phase3-screenshots/08-learning-workspace-lab.png
?? docs/student-portal-team/phase3-screenshots/09-mobile-workspace.png
?? docs/student-portal-team/phase3-screenshots/10-arabic-rtl-workspace.png
?? docs/student-portal-team/phase3-screenshots/11-insufficient-evidence.png
?? docs/student-portal-team/phase3-screenshots/12-empty-enrollment.png
?? docs/student-portal-team/phase3-screenshots/13-unconfirmed-term.png
?? docs/student-portal-team/phase3-screenshots/14-courses-unavailable.png
?? docs/student-portal-team/phase3-screenshots/15-course-overview-light.png
?? docs/student-portal-team/phase3-screenshots/16-learning-workspace-light.png
?? docs/student-portal-team/phase3-screenshots/17-announcements-unavailable.png
?? docs/student-portal-team/phase3-screenshots/18-my-courses-mobile.png
?? docs/student-portal-team/phase3-screenshots/NOTCH_Phase3_Palette_Demo.html
```

Generated `.next-build-phase2b/`, `.next-build-phase3/`, and `.next-preview-phase3/` outputs are ignored by `Notch-Demo/frontend/.gitignore`.
