# Admin Portal API

Code: `apps/administration/`. Frontend: `Notch-Demo/frontend/app/admin/` and `features/admin/`.

## Who is an administrator

An administrator is an `Account` with `is_staff=True`. What they may do comes from Django permissions of the app `administration`, granted through three groups (created by migration `0002_admin_groups`):

| Capability (`/me` name) | Super Admin | Academic Admin | User Management Admin |
|---|:-:|:-:|:-:|
| `admin.users.view` | ✓ | ✓ | ✓ |
| `admin.users.create` | ✓ |  | ✓ |
| `admin.users.update` | ✓ |  | ✓ |
| `admin.users.deactivate` | ✓ |  | ✓ |
| `admin.courses.manage` | ✓ | ✓ |  |
| `admin.enrollments.manage` | ✓ | ✓ |  |
| `admin.advisors.assign` | ✓ | ✓ |  |
| `admin.curriculum.manage` | ✓ | ✓ |  |
| `admin.reports.view` | ✓ | ✓ | ✓ |
| `admin.audit.view` | ✓ | ✓ |  |
| `admin.settings.manage` | ✓ |  |  |
| `admin.permissions.manage` | ✓ |  |  |

The group table above mirrors `GROUPS` in `apps/administration/models.py`; the code is authoritative. A superuser holds every capability.

- Anyone who is not an active administrator gets **404** on every `/api/v1/admin/...` endpoint (the same as an unknown resource).
- An administrator without the capability gets **403** with code `forbidden`.
- `GET /me` returns `role: "admin"` and `admin: {capabilities, is_superuser}` for an administrator without an academic membership; nothing changes for other users.
- An administrator can only grant groups whose capabilities they hold, cannot change their own groups or status, cannot act on superusers, and cannot remove the last active Super Admin.

## Data rules

- People are written to the reference tables (`users`, `memberships`, `course_access`, `advisor_assignments`) and to `Account` and `AcademicProfile` in one transaction. A failure leaves nothing behind.
- Nothing is deleted. Deactivating sets `Account.is_active` and `memberships.active` to false; removing an enrollment, teaching assignment or advisor assignment sets `active=false`.
- Faculties, majors and courses are catalog records written only through `RecordRepository`. Archiving is stored as `status: "archived"` in the record; a faculty or major with active children cannot be archived.
- A generated temporary password is returned once in the create/reset response and is never stored in the audit log.
- Every write is recorded in the append-only audit log (`admin.*`, `catalog.*`, `term.*`, `account.create`, `settings.*`).

## Academic terms

- A term is one semester (`fall`, `spring`, `summer`) of one year (2000–2100), unique per tenant. Its `code` (`fall-2026`), names (`Fall 2026` / `خريف 2026`) and academic-year label (`2026/2027`) are derived from semester and year.
- Exactly one term per tenant can be current (`nb_academic_term_one_current`). Only administrators with `courses_manage` set it (`POST admin/terms/<id>/current`). Every signed-in user reads it from `GET /api/v1/academic-terms/current`; the four portals show it in the top bar.
- Every course belongs to one term: `nb_course_term` holds one row per course with a non-null foreign key to the term (`PROTECT`). Courses are records in the reference `records` table, which Django does not own, so the link lives here. Admin course creation requires `term_id`, or `year` and `semester` naming an existing term. Courses created in the instructor catalog, study map or `import_reference_course` join the current term (refused if none is set).
- Moving a course with active students to another term needs `confirm_term_change: true`; enrollments and learning data are not changed. A term's semester or year cannot change while it has courses.
- Changing the current term never changes a course's term or anyone's access.
- `GET /courses` (student and instructor portals), the advisor student view and every admin course payload include `term: {id, code, semester, year, name, is_current}`.
- Migration `0004` created Fall 2026 for each tenant, made it current where no term was current, and linked every course without a term to it (or to the term named by a legacy `termCode`). Migration `0005` limits a student's study year to 1–4.

## Endpoints (all under `/api/v1/admin/`)

| Method and path | Capability |
|---|---|
| `GET dashboard` | users.view |
| `GET students\|instructors\|advisors` (q, status, faculty_id, major_id, academic_year, course_id, advisor_id, term_code, sort, dir, page, page_size) | users.view |
| `POST students\|instructors\|advisors` | users.create |
| `GET\|PATCH <people>/<id>` | users.view / users.update |
| `POST <people>/<id>/status` `{active}` | users.deactivate |
| `POST <people>/<id>/password` | users.update |
| `GET catalog` | users.view |
| `POST faculties`, `PATCH faculties/<id>`, `POST majors`, `PATCH majors/<id>` | courses.manage |
| `GET\|POST courses` (filters: year, semester, term_id), `GET\|PATCH courses/<id>` | users.view / courses.manage |
| `GET\|POST enrollments`, `POST enrollments/remove` | users.view / enrollments.manage |
| `GET\|POST\|PATCH teaching`, `POST teaching/remove` | users.view / enrollments.manage |
| `GET\|POST advising`, `POST advising/remove` | users.view / advisors.assign |
| `GET\|POST terms`, `PATCH terms/<id>`, `POST terms/<id>/current` | users.view / courses.manage |
| `GET curricula-overview`, `POST students/<id>/curriculum-assignment` | curriculum.manage |
| `GET reports` (from, to, faculty_id, major_id, course_id, term_code) | reports.view |
| `GET exports/<students\|instructors\|advisors\|courses\|enrollments\|teaching\|advising>` (CSV) | reports.view |
| `GET activity` (actor, action, entity, entity_id, from, to) | audit.view |
| `GET\|PUT settings` | users.view / settings.manage |
| `GET settings/public`, `POST me/password` | any administrator |
| `GET\|POST administrators`, `PUT administrators/<id>/groups`, `POST administrators/<id>/status` | permissions.manage |

The older curriculum endpoints (`admin/curricula...`, `admin/students/<id>/curriculum`, `admin/students/<id>/academic-records` in `apps/courses`) are unchanged and still allow any staff account.

Errors use the usual envelope `{"error": {"code", "message", "details"}}`; field problems are in `details` as `{field: [code]}` (`required`, `invalid`, `duplicate`, `unknown`, `cycle`, ...).
