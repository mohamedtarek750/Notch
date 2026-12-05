# Student Roadmap and academic curriculum

Person 2 handover. Branch `claude/student-roadmap`.

The Roadmap (`/student/roadmap`) shows the student's official, published curriculum as an interactive course graph. From an enrolled course, the student can drill down into the existing Knowledge Model: course → lecture → concept → sub-concept. It shows mastery and prerequisite gaps that already exist, and links into the existing learning pages. It adds no new mastery calculation and no new adaptive decision.

## 1. What was reused, extended or added

| Area | Status | Where |
|---|---|---|
| Faculties, majors, courses, enrollment (`course_access`) | Reused unchanged | `apps/courses`, `apps/reference` |
| Course graph, learning structure, readiness, practice and learning pages | Reused unchanged | `GET /courses/{id}/graph`, `/learning/structure`, `/learning/readiness`; `/student/courses/{id}/progress?objective=`, `/practice?objective=`, `/lectures/{key}` |
| Graph renderer | Reused library (`@xyflow/react`, already a dependency); the layout is new and specific to the roadmap | `Notch-Demo/frontend/features/student/roadmap/` |
| Curriculum drafts and published versions | New record kinds `curriculum_draft` and `curriculum_release` in `records` (no migration) | `apps/reference/schemas.py`, `apps/reference/records.py` |
| Curriculum validation | New, pure | `apps/courses/curriculum_domain.py` |
| Admin draft → correction → publication API | New | `apps/courses/curriculum.py`, `curriculum_views.py` |
| Deterministic study-map extraction (no AI model) | New | `apps/courses/study_map_extract.py`, `manage.py import_study_map` |
| Curriculum assignment and verified academic records | **New tables** (owner approved) | `apps/courses/models.py`, migration `courses/0001_academic_records` |
| Student roadmap API | New | `apps/courses/academic.py`, `GET /api/v1/me/roadmap` |
| Student navigation | Extended: Home, Dashboard, Courses, **Roadmap**, Chatbot (Chatbot kept) | `features/student/portal/navigation.tsx` (Person 3 file) |
| Live-data banner | Extended: `/student/roadmap` is marked as real data | `features/student/live/workspace.tsx` (Person 3 file) |
| Demo data | New, local only (`DEBUG`) | `manage.py seed_demo_roadmap`, `apps/courses/fixtures/sut_dsai_study_map.json` |

## 2. Data and ownership

- **Curriculum content** (programs, levels, semesters, courses, credit hours, prerequisites, elective groups, internships, source provenance) is stored as records. A draft is identified as `curriculum-draft:{draftId}:{revision}`; a correction adds a new revision. A published version is identified as `curriculum:{majorId}:{version}`; its unique id is the concurrency guard. Publishing never changes an earlier version.
- **Assignment and completion** name a student, and D23 refuses learner identifiers in `records`. They live in two append-only tables, approved by the owner:
  - `nb_curriculum_assignment` (account, major, version, assigned_at, assigned_by)
  - `nb_academic_record` (account, course code, term, status `completed|failed|withdrawn`, recorded_at, recorded_by)

  Both tables have:
  - tenant RLS (`ENABLE` and `FORCE`);
  - a statement trigger that refuses `UPDATE` and `DELETE`;
  - an ORM queryset whose `update`, `delete` and `bulk_update` raise.

  The newest row wins. These are official academic records, so learner-data erasure (D20/D14) does not remove them, and an account that has them cannot be deleted (`PROTECT`).
- **Course identity:** a curriculum course links to a platform course only through an explicit `courseId`. Matching codes alone are never merged; validation only suggests a link (`unlinked_existing_course`).
- **Migration safety:** the migration only adds tables, policies and triggers. Its reverse drops the triggers and the function.

## 3. API

All responses use the standard error envelope. Any unauthorized request gets the same `404` as an unknown id.

| Method and path | Who | Purpose |
|---|---|---|
| `GET /api/v1/admin/curricula?major_id=` | active staff | Latest drafts and published versions |
| `POST /api/v1/admin/curricula/drafts` `{curriculum}` | staff | Create a draft. The response lists blocking issues and warnings |
| `GET`/`PUT /api/v1/admin/curricula/drafts/{draftId}` `{base_revision, curriculum}` | staff | Read or correct a draft. A stale base revision gives `409`; `majorId` cannot change |
| `POST /api/v1/admin/curricula/drafts/{draftId}/publish` `{revision, acknowledge_warnings}` | staff | Explicit publication. Blocking issues give `400`; unacknowledged warnings give `409` |
| `GET /api/v1/admin/curricula/{majorId}/versions/{version}` | staff | A published version |
| `GET`/`POST /api/v1/admin/students/{studentId}/curriculum` `{major_id, version}` | staff | Assignment history, or assign a **published** version |
| `POST /api/v1/admin/students/{studentId}/academic-records` `{course_code, term, status}` | staff | Record a verified academic status |
| `GET /api/v1/me/roadmap` | active student | `{"state":"no_curriculum"}` or the assigned version (see below) |

`/me/roadmap` returns, for each course: `code, title, kind, credit_hours, contact_hours, workload, lecture, tutorial, lab, description, prerequisites, dependents, status, academic_record, course_id, knowledge_map`.

- `status` is `completed` when the newest verified record says so, `enrolled` when the student has active `course_access` on an explicitly linked course, and `not_enrolled` otherwise. It is never inferred from the academic year or from mastery.
- `course_id` is returned **only** for an enrolled linked course. Other courses carry academic metadata only. The course graph and learning endpoints keep their own enrollment checks; the roadmap grants nothing.
- Drafts never reach students. A newly published version reaches a student only through a new assignment.

OpenAPI is owned by Person 3. These endpoints still need to be added there (see section 9).

## 4. Admin import workflow

The workflow is: upload → extraction → validation → draft → correction → explicit approval → publication.

1. **Extraction** runs outside the app container, which has no PDF tool: `pdftotext -bbox-layout study_map.pdf map.html`.
2. List the programs, then store one as a draft:
   - `python manage.py import_study_map --bbox map.html --list`
   - `python manage.py import_study_map --bbox map.html --program "<exact title>" --major <majorId> --label 2026`
   - The command reads course boxes, credit, contact and workload hours, lecture, tutorial and lab hours, prerequisites, internships and elective groups. It also stores page provenance and the file's SHA-256.
   - It checks each semester's credit total against the source's own TCH figure and records any mismatch as an extraction note. On the SUT map, all 14 programs read with no notes.
   - It never publishes.
3. Review the draft's issues through the API, correct it with `PUT` (each correction is a new revision), then publish with an explicit acknowledgement of the warnings.
4. Assign the published version to students.

The source never states how many elective options must be chosen, so `select` stays empty and a warning asks the admin to fill it in. Nothing is invented.

## 5. Frontend

- **Academic graph.** One band per level and semester (internships get their own band). Course nodes are placed in curriculum order, and official prerequisite edges point from the prerequisite to the course that requires it.
  - Prerequisites outside the curriculum (for example `GEN011`) are listed in the details panel rather than drawn as edges.
  - Enrolled courses use purple emphasis; verified completion uses a restrained success style; non-enrolled courses are neutral. Each state also has an icon and text, so color is never the only signal.
- **Controls.**
  - Full roadmap / My semester. My semester shows the rows that hold an enrolled course; when there are none, a button returns to the full roadmap.
  - Course search (Enter centres the first match).
  - Level and enrollment filters, which dim non-matching courses without hiding the context.
  - Direct prerequisites, or the complete prerequisite chain. Traversal is cycle-safe.
  - Reset, zoom buttons, fit to view, minimap, a collapsible legend, and a collapsible details panel. On narrow screens the panel becomes a bottom sheet.
  - The first view centres on the current semester at a readable zoom. The whole curriculum stays loaded and pannable.
- **Elective groups** expand into an extra row of options under the group. The details panel lists each option with its verified status and the official selection count, when stated.
- **Course details.**
  - Code, level, semester, type, credit, contact and workload hours, weekly lecture, tutorial and lab hours, the academic record, prerequisites and dependents (both clickable).
  - For an enrolled course: the count of mastered and not-assessed concepts, read lazily from `learning/structure`; no new aggregation. It also offers **Explore Knowledge Map** and a link to the course.
  - Otherwise: "Academic information only".
- **Knowledge drill-down.** The structure and graph of a course load only when it is opened.
  - Course map: lectures, linked where a concept in one lecture is a prerequisite in another.
  - Lecture map: its concepts, plus prerequisites from other lectures or course foundations, which are styled as supporting knowledge. Related and hierarchy edges come from the published graph.
  - Concept map: the concept, its direct prerequisites, its sub-concepts (containment) and its dependents.
  - Sub-concept details: a shared sub-concept is counted once.
  - Breadcrumbs move between levels. The position, selection, zoom and view of each level are kept, including across a visit to a learning page (`sessionStorage`).
- **Mastery and gaps** come from the existing evidence bands and the readiness decision:
  - `confirmed_gap` → Confirmed gap
  - `significant` → Suspected gap
  - `minor` → Low mastery
  - `low_confidence` → Insufficient evidence

  Missing evidence shows "Not assessed", never 0%. The engine's own reason text appears as "Recommended support".
- **Actions** link into existing pages only:

  | State | Action | Destination |
  |---|---|---|
  | `remediate` | Review prerequisite | Remediation target's learning page |
  | `diagnostic_first` | Check understanding | Concept's learning page |
  | Not assessed | Start learning | Learning page |
  | Insufficient evidence | Continue learning | Learning page |
  | Developing | Practice concept | Practice |
  | Mastered | Refresh knowledge | Practice |

  Those pages re-check authorization on the backend.
- **Demo mode** (no API) shows a notice and no invented curriculum.

## 6. Running it

Follow the root `README.md`. The added step is:

```bash
docker compose run --rm -e DJANGO_DEBUG=True app python manage.py seed_demo_roadmap --sample-records
```

This command:

- creates the faculty and major for SUT DSAI, if missing;
- stores the official DSAI curriculum as a draft and publishes version 1 through the normal validation path (0 blocking issues; 2 warning types are acknowledged);
- links CET351 explicitly;
- assigns the curriculum to `student@notch.test`;
- with `--sample-records`, adds labelled sample completions for Levels 1–2.

It is idempotent and refuses to run unless `DJANGO_DEBUG` is on.

CET351's knowledge map stays empty until an instructor publishes its graph, which needs the AI key. Until then, the panel says that progress is not available yet.

## 7. Tests and results (real runs)

- **Backend** (`docker compose run --rm app python -m pytest -q`): 1422 passed and 32 skipped.
  - The one failure is the existing `test_no_raw_sql`, on `learning/tests/test_d43_events.py` and `jobs/tests/test_engine_kinds.py`. Both predate this work and were not touched.
  - Roadmap-specific suites:
    - `apps/courses/tests/test_curriculum.py` (11)
    - `test_study_map_extract.py` (4)
    - `test_roadmap.py` (6): no curriculum, draft invisibility, admin-only writes, non-student `404`, statuses from enrollment and verified records only, `course_id` only for enrolled courses, version isolation through assignment, append-only refusal (ORM and database trigger), and the seed command.
  - `ruff check .` is clean, and `makemigrations --check` finds no changes.
- **Frontend:**
  - `npm run typecheck` is clean.
  - `npm test` passes 104 of 104, including the 10 tests in `tests/student-roadmap.test.ts`: rows and current semester, option rows, edges and outside prerequisites, highlighting and cycles, filters, drill-down from the structure, layering on a cycle, no 0% for missing evidence, gaps and actions from readiness, and breadcrumbs.
  - ESLint shows no errors. Its 11 warnings are in older files.
- **Demo-mode browser suite** (`playwright.student.config.ts`, now also checking the Roadmap link): 7 passed, 1 failed.
  - The failure is "Arabic, dark mode…": it expects an html theme attribute that the current appearance code no longer sets. It fails the same way with these changes removed.

## 8. Browser verification

A production build was run against the real backend, logged in as the demo student. The checks were run in Chromium at 1440×1000 and 390×844, in dark, light and Arabic (RTL). They confirmed:

- the navigation shows Roadmap and keeps Chatbot;
- 45 nodes appear (43 semester courses and 2 internships): 21 completed, 1 enrolled, 23 not enrolled;
- selecting CET351 dims 41 unrelated courses;
- My semester shows the 6 courses of Level 3 Fall;
- a non-enrolled course shows "Academic information only" and no Explore button;
- the phone layout has no horizontal overflow and uses a bottom-sheet panel;
- returning through the breadcrumb restores the selection;
- there were no console errors.

The knowledge levels were checked with **intercepted, synthetic** structure, graph and readiness responses, because no graph is published locally. The screenshots whose names end in `-synthetic` show those values; they are not real learner data. They confirmed the gap labels, the recommended support, the action link (`/student/courses/CET351/progress?objective=…`) and "Not assessed" for an unassessed sub-concept.

The screenshots are in `roadmap-screenshots/`.

Docker image builds could not be run in this verification environment (its proxy certificate is not trusted inside `docker build`). The backend ran from the existing tool image, and the frontend ran from a local `next build`. Docker Compose itself was not exercised end to end.

## 9. Remaining work and dependencies

- **Person 3:**
  - add the endpoints in section 3 to OpenAPI and `SHARED_CONTRACTS.md`;
  - review the navigation entry and the live-banner route added to their files;
  - decide where Chatbot finally sits.
- **Person 1:**
  - nothing is required. The roadmap only reads `learning/structure` and `learning/readiness`.
  - Course- or lecture-level mastery percentages are **not** shown, because no approved aggregation exists. Counts of mastered and not-assessed concepts are shown instead.
- **Instructor / Knowledge Model:** a published graph for CET351 is needed for its knowledge map to show content.
- **Admin portal:**
  - there is no admin UI yet; the admin workflow is available through the API and the `import_study_map` command;
  - in-app PDF upload needs a PDF tool in the app image, or extraction in the engine;
  - `feature/admin-portal` was not merged.
- **Not implemented:**
  - an "Upcoming" academic status, which would need an official planning source rather than the academic year;
  - a separate "related knowledge" relation at course level, since only official prerequisites exist there.
