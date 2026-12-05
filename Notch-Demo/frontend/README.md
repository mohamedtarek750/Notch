# Notch-Demo frontend

Shared Next.js application for the Notch Phase 1 demo. Everything is fictional and simulated; see [shared architecture](../shared/ARCHITECTURE.md) and the [demo agreement](../DEMO-AGREEMENTS.md).

Requires Node 22.18 or later (for `npm test`).

## API mode

`NEXT_PUBLIC_API_MODE=demo` is the default, including when the variable is unset.
Set `NEXT_PUBLIC_API_MODE=live` before starting Next or building the browser bundle
to enable Django session login (`/login`), `/me`, the student course catalog and
enrollment, and practice at `/student/courses/<courseId>/practice`. The legacy
`/student/st9?courseId=<courseId>&conceptId=<objectiveId>` entry also uses live practice.

Live requests use relative `/api/v1` URLs. Serve the frontend and Django behind
the same origin/proxy, including `/api/v1/auth/csrf`; no Next API routes are added.
Writes read the current `csrftoken` cookie and send `X-CSRFToken`, with same-origin
session credentials. Course consent must already be active for practice; a
consent-required response is displayed without enrolling or consenting silently.

Other features remain demos. In live mode all demo learning persistence is
disabled, and account, delivery, hint, attempt and mastery state stays in memory.
Existing demo keys are neither read nor changed. Appearance is the only frontend
preference that still uses localStorage. Switching back to demo restores its
existing persistence behavior.

`npm run test:live` runs browser tests with intercepted contract-shaped responses;
it does not establish Django integration. Run it separately from the demo browser
suites because Next dev shares its build directory. `npm test` covers CSRF,
payload privacy, persistence isolation and idempotent practice retries.

For real-server verification, create the isolated local Postgres 18 database with
`scripts/make_db.ps1 -Name notch_t09a` from the repository root, then run migrations
with `POSTGRES_DB=notch_t09a`, `POSTGRES_HOST=127.0.0.1`, and `POSTGRES_PORT=5440`.
Use the project's Django 5.2 virtual environment. `T09A_PYTHON` can select its Python
executable; the local default is `D:/adaptive-learning-platform/.venv/Scripts/python.exe`.

`npm run test:real` starts Django on 8010 and Next on 3019 with live mode enabled.
The optional server-only `NOTCH_API_PROXY_TARGET` enables the same-origin `/api/v1`
rewrite; the real suite sets it to the local Django origin. Its launch helper
trusts only that local frontend origin for CSRF and does not load `.env`.
Global setup invokes `create_account` for separate student, staff instructor and
advisor identities, using generated private passwords in an ignored local file.
It imports CET351 and adds a valid test-only graph/item to this isolated database.
A fresh learner per run preserves append-only events and avoids exhausting the
one test question family. Real browser tracing is disabled to protect credentials.
The projects are `student` and `advisor`; advisor checks cover real auth/permissions
and the existing demo screens, since advisor API endpoints are not built yet.

Live screens (T-09b): `/login` sends each role home (student courses, instructor
materials, advisor caseload). Students also get the learning path; instructors get
materials with page review, a review queue and tutor-strictness settings (review
and publish rights come from `/me`); advisors get the assigned caseload only.
Roles cannot open each other's live screens. Materials, settings and the caseload use the staff endpoints; page review has no
endpoint yet, so its buttons fail with a notice until it exists. Other screens stay demos.

`npm run test:django` runs the live browser tests against a real Django on port 8020
(database `notch_t09b`) behind a same-site proxy on 3020 (`tests/live/proxy.mjs`).
Set `NOTCH_PYTHON` to the project virtualenv's Python and run `scripts/make_db.ps1
-Name notch_t09b` plus `python manage.py migrate` once. `tests/live/seed_django.py`
seeds test accounts and one course; a fresh student is created per run.

```
npm ci
npm run dev        # http://localhost:3000 → /demo
npm run lint
npm run typecheck
npm test           # assessment, permission and persistence rules
npm run build
```

Structure: `app/` routes and portal layouts · `components/` shared UI · `features/<portal>/` portal views · `services/` pure rules · `store/` shared state · `lib/` routes, permissions, utils · `data/` fixtures · `types/` contracts · `tests/` unit tests.

Run lint, typecheck, test and build before requesting review.

## Student workspace

The Student sidebar has Home (`/student`), Dashboard (`/student/dashboard`),
Courses (`/student/courses`), and Chatbot (`/student/chatbot`). Each of the five
courses has Progress, Announcements, Lectures, Labs, Submissions, Grades, and
Extra Materials under `/student/courses/<courseId>/<section>`. Existing ST1–ST21
routes remain available. Instructor and Advisor retain their existing portals.

The implementation is in `features/student/portal/`:

- `data.ts`: typed bilingual fixtures, lessons, labs, assessments, calendar,
  announcements, and temporary learning-preference questions.
- `store.ts`: validated, versioned browser persistence per fictional student for
  onboarding, completed activities, drafts, submissions, and course conversations.
- `tutor.ts`: deterministic course-grounded replies, with no model or backend call.
- `context.tsx`: language, RTL, hydration, and shared-shell integration.

Python and Mathematics read concept mastery from the existing shared demo store.
The three additional courses are Student-only mock extensions requested for this
workspace; existing shared enrollment and instructor/advisor contracts are intact.
Completing a lesson updates completion across Student views, not assessed mastery.
Calendar fixtures intentionally use 24 November 2026 as the demo date, in Cairo time.
Learning preferences are an editable question-bank scaffold, not a fixed diagnosis.

Run `npm run test:student` for the eight browser flows, including onboarding,
all 35 course sections, draft restoration, completion, tutor conversations, calendar,
downloads, invalid routes, Arabic RTL, and desktop/tablet/mobile layouts. The suite
uses `localhost` to match Next's dev origin and saves visual evidence under the
ignored `test-results/student/` directory. `npm test` requires Node 22.18+.

## Instructor workspace

The Instructor sidebar (`features/instructor/portal/navigation.tsx`) opens a bilingual (EN/AR, RTL) workspace built on mock data and a fixed demo clock (25 November 2026, Cairo time).

| Route | Code | What it does |
|---|---|---|
| `/instructor` | `features/instructor/dashboard/` | Dashboard: week status, roadblocks, out-of-bound tutor questions |
| `/instructor/courses` | `features/instructor/portal/` | My Courses: lessons, materials, announcements, grades, progress, submissions |
| `/instructor/semester` | `features/instructor/semester/` | Semester Preparation |
| `/instructor/question-bank` | `features/instructor/qbank/` | Question Bank with review states |
| `/instructor/approvals`, `/student-management`, `/assessments`, `/chatbot`, `/calendar`, `/out-of-bound`, `/content-issues` | `features/instructor/portal/` | Approvals, students, assessments, tutor chatbot, calendar, unanswerable tutor questions, content issues |
| `/instructor/analytics` | `features/instructor/analytics/` | Learning Analytics: mastery heatmap, concepts, prerequisites, progress, engagement, at-risk, export |
| `/instructor/reports` | `features/instructor/reports/` | Course Reports and exam preparation: readiness, revision plans, mock exams from approved questions, four report types (CSV, print to PDF) |
| `/instructor/coursework` | `features/instructor/coursework/` | Assignments, attendance and communication |
| `/instructor/preferences` | `features/instructor/settings/` | Settings & Permissions: six sections, role-gated, save/discard/reset |

The older IN-numbered screens (`/instructor/settings`, `/instructor/students`, and so on) are unchanged.

Rules that apply across these pages:

- Estimated mastery is shown separately from official grades and never changes a grade. Attendance never penalises a student unless a course policy says so.
- Missing evidence (fewer than 3 attempts) shows as "Insufficient evidence", never zero. Scale: Low under 50, Developing 50-74, High 75 and above.
- Readiness is an estimate. Mock exams use approved Question Bank items only.
- Settings are role-gated (Course Instructor, TA, Coordinator, Dept Admin) with a request-access flow; administrator rights cannot be self-granted. The tutor stays grounded in permitted materials and no setting claims to remove errors.
- State: the portal store and the settings store (`notch-instructor-settings-v1`) persist in the browser; coursework, reports, dashboard and question-bank extension stores are session-only.
- Not yet wired: mastery threshold, strictness and tutor settings are stored but do not change analytics, reports or the tutor.
- Testing: these pages are covered by typecheck, lint and manual browser runs. The Playwright suites cover only student and advisor flows.
