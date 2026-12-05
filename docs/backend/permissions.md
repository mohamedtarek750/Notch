# Roles and permissions

Roles (from `memberships.role` in the reference): `student`, `instructor`, `advisor`. Django staff/superuser is separate and only for admin/ops.

Course scope (from `course_access`): a user has a role per course, with flags `can_review` and `can_publish` for instructors. Advisors see only students linked by `AdvisorAssignment`.

| Capability | student | instructor | advisor |
|---|---|---|---|
| Read own profile, consent, mastery, path | yes | – | – |
| Submit attempts, request hints, spaced-review ratings | own, active consent only | – | – |
| Read course structure and published graph | enrolled courses | taught courses | assigned students' courses |
| Upload and review materials, edit evidence status | – | taught courses, `can_review` | – |
| Run knowledge builds, review prerequisite edges | – | `can_review` | – |
| Publish graph release or question bank | – | `can_publish` | – |
| Draft/approve questions | – | `can_review` | – |
| Post interventions, overrides, announcements; set tutor strictness, open post-test | – | taught courses, `can_publish` | – |
| Create faculty/major/course, import study map, set prerequisites | – | `can_publish` on any course | – |
| Enroll in open-enrollment course | yes | – | – |
| Research export (JSONL) | – | staff only, protocol flag on | – |
| See student names and progress | – | taught courses | assigned students only |
| Advisor caseload, risk flags, notes | – | – | assigned students |
| Pseudonymised research export | – | – | – (staff + approved protocol only) |
| Tutor | enrolled course, not during a protected exam | preview | – |

Rules enforced in code, not only in the UI:

1. Every queryset is filtered by course membership. A missing membership returns 404, not 403, to avoid leaking existence.
2. Writes that create learning events require an **active** `ConsentRecord`; otherwise 409 `consent_required`.
3. Events never contain names, emails, answer text or durations (D9).
4. Student-visible serializers never include `is_correct` for unanswered items, answer keys, or unpublished items.
5. Audit: every instructor/advisor mutation writes an `AuditEvent` (actor, action, entity, timestamp, no payload with personal data).
6. Role/scope matrix is covered by a generated test: for every endpoint × role, expected status code.
