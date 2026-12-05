# Data model: shared database, layered (D12)

One Postgres database, three layers.

```
L2  Django-owned tables   (new, typed, managed by Django migrations)   prefix nb_
L1  Django mappings       (unmanaged models over their tables)         managed = False
L0  Their SQL schema      reference/tilwa/migrations/001..010          applied as-is, untouched
```

## L0: their schema, applied unchanged

- Applied by Django migration `core.0001_reference_schema` (a `RunSQL` that executes the reference files in order, recorded in `schema_migrations` so the TypeScript engine's own runner sees them as applied). Never edit those files; fixes go in new L2 migrations or an `011+` SQL file owned by us (`db/sql/`).
- Row-level security stays on. Django middleware executes `SET LOCAL app.tenant_id = '<NOTCH_TENANT_ID>'` at the start of every request transaction (`ATOMIC_REQUESTS = True`). Without it their tables return nothing.
- The Django DB role is the table owner, so it must `FORCE` nothing extra; the engine role is separate (see `engine-jobs.md`).
- `demo_workspaces`, `auth_sessions` and the demo login are **not used**. They stay in the schema, empty, until optimisation removes them.

## L1: unmanaged mappings (Django 5.2 `CompositePrimaryKey`)

| Their table | Django model (app `reference`) | Access |
|---|---|---|
| `users` (tenant_id, id, name jsonb, external_id) | `RefUser` | read; Django creates rows through the account service only |
| `memberships` | `RefMembership` | read/write via service |
| `course_access` | `RefCourseAccess` | read/write via service |
| `advisor_assignments` | `RefAdvisorAssignment` | read/write via service |
| `records` (kind, course_id, owner_id, data jsonb) | `RefRecord` | read/write, **typed accessors per kind** (below) |
| `material_versions`, `evidence_chunks`, `model_traces`, `chunk_embeddings`, `material_fingerprints` (migration 009, upload duplicate detection) | `RefMaterialVersion`, `RefEvidenceChunk`, `RefModelTrace`, `RefEmbedding`, `RefMaterialFingerprint` | read; engine writes. **Exception (D35):** Django may update the review fields (`status`, `note`) of `evidence_chunks` through one repository method |
| `km_identities`, `km_memberships`, `km_citations`, `km_edges` | `RefKm*` | read only (derived index from `graph_release` records, maintained by their trigger) |
| `km_build_jobs`, `km_build_results` | `RefBuildJob`, `RefBuildResult` | Django enqueues and cancels, engine processes |
| `exam_sessions`, `policy_versions`, `audit_events` | `RefExamSession`, `RefPolicy`, `RefAudit` | read/write via service |
| `demo_sis.*` | not mapped in v1 (open item 3) | – |

Notes: Django cannot define a foreign key onto a composite key, so L1 models carry plain `tenant_id`/`user_id` columns and joins go through managers. Never use `inspectdb` output directly; models are hand-written and reviewed.

### `records` kinds (their generic JSON table) and where they go

| kind | Owner of the data in v1 | Plan |
|---|---|---|
| `course`, `faculty`, `major`, `objective`, `item`, `graph_release`, `qb_settings`, `knowledge_proposal`, `knowledge_review` (real reference kind names; `lecture` is only a UI node kind, `bank_*`, `proposal` and `build_review` do not exist). `concept` and `tree_layout` exist in the reference but get accessors only when a task needs them | L1 `RefRecord` typed accessors, read/write | Optimise later into real tables (`nb_course`, `nb_item`, …) |
| `state` (per learner per objective mastery) | **Replaced** by `nb_mastery_snapshot` (L2). Existing rows kept, no longer written | Backfill snapshots from `state` once |
| `attempt`, `event`, `review`, `recommendation`, `portfolio` | **Replaced** by `nb_interaction_event`, `nb_routing_decision`, `nb_review_schedule` (L2). Existing rows kept as read-only history | D9: new writes never contain answer text or durations |
| `tutor_memory` | not written (open item 1) | – |

## L2: Django-owned tables (new)

Keys referencing their data are plain text `(user_id)`, `(course_id)`, `(objective_id)`, validated by the service layer (no DB foreign keys onto composite keys; add constraint triggers only if a bug demands it).

| Table (model) | Purpose | Key constraints |
|---|---|---|
| `nb_account` | Login identity. Django `AbstractBaseUser`: `id`, `university_email` (unique), `password` (Django hash), `ref_user_id` (unique, → `users.id`), `is_active`, `display_name_ar/en` | One account per `users` row. Password hashing by Django only |
| `nb_consent_record` | `learner_id`, `course_id`, `form_version`, `status` (`active`/`withdrawn`), `consented_at`, `withdrawn_at` | Unique active consent per learner+course |
| `nb_learner` | Pseudonym: `learner_id` (random UUID), `account_id`, `course_id`, `status` | Unique (`account_id`, `course_id`) |
| `nb_learning_session` | `id`, `learner_id`, `course_id`, `started_at`, `ended_at` | – |
| `nb_interaction_event` | **Append-only.** `event_id` (UUID), `learner_id`, `course_id`, `session_id`, `event_type` (`answer_submitted`, `hint_requested`, `resource_opened`, `review_rated`, `diagnosis_outcome`, `prerequisite_warning`, `explanation_shown`), `occurred_at`, `received_at`, `schema_version`, `client_sequence`, `item_id`, `objective_id`, `is_correct` (null unless answer), `payload` jsonb (whitelisted keys) | DB trigger rejects UPDATE/DELETE. Unique (`learner_id`, `client_sequence`) for idempotency. No duration, no answer text, no email/name |
| `nb_mastery_snapshot` | `learner_id`, `course_id`, `objective_id`, `mastery` (0–1), `model_name` (`bkt`), `model_version`, `computed_at`, `based_on_event_id` | Append-only history; latest by `computed_at` |
| `nb_routing_decision` (+ `_step`, `_recommendation`) | Why a path was suggested (see `docs/database-schema.md`) | Steps ordered by `position` |
| `nb_review_schedule` | Spaced-repetition due dates per learner+item from `nextReviewInterval` | – |
| `nb_exam_plan` | Student exam date and weighted concepts (reference `exam-save`) | – |
| `nb_advisor_note` | Advisor notes on an assigned student, course-scoped | Advisor must be assigned |
| `nb_delivery` | Server-issued delivery of an item to a learner: `delivery_id`, `learner_id`, `item_id`, `family_id` (copied from the item's `familyId`), `objective_id`, `difficulty`, `context`, `assisted` (bool, default false; set true server-side on the first hint request for this delivery), `hints_used` (int), `run_id` (uuid, nullable: set by `posttest/start` and `mock-exams/{id}/start`), `exam_id` (text, nullable: mock exams only), `issued_at`, `item_digest` (sha256 hex of the item's canonical content at delivery time), `key_ref` (the item's correct option or step id(s) copied at delivery time; item content, never learner input; never returned by the API), `choice_ids` (jsonb array: every option or step id offered at delivery; item structure, not learner input). An attempt must pick an id in `choice_ids` (else 400); correctness is judged against `key_ref`. Grading uses `key_ref`, not the current item. Lets the API validate attempts without trusting the client and tells the domain which attempts were assisted. Holds no learner answer | One row per delivery |
| `nb_diagnosis_episode` | Struggle-diagnosis episodes and outcomes (`choice`, `helped`) | – |
| `nb_mock_result`, `nb_posttest_result` | Scores and counts per mock exam / post-test (numbers only) | – |
| `nb_survey_response` | Likert answers (8 integer columns, 1..5), no free text | One per learner+course |
| `nb_intervention`, `nb_override`, `nb_announcement` | Instructor-authored bilingual content and status overrides (`override.reason` is instructor text, never learner text) | Override undo = soft delete, audited |
| `nb_course_setting` | `tutor_strictness`, `posttest_open` per course | – |
| `nb_preference` | Per-account lesson language, presentation, UI language | – |
| `nb_engine_job` | Generic engine jobs and results (see `engine-jobs.md`, `engine-payloads.md`) incl. `retain_until` | Purge job nulls `payload`/`result` of `tutor_answer` after 24 h |
| `nb_material_order` | `course_id`, `source_key`, `lecture_number` (1..200), `updated_by`, `updated_at`; unique `(course_id, lecture_number)` and `(course_id, source_key)`. Django-owned side table because `material_versions` is engine-owned (D46). Keyed by `source_key` so a revision keeps its number | Mutable (not learning data) |
| `nb_scope_miss_counter` | `course_id`, `objective_id` (nullable), `day`, `reason` (`no_evidence`, `out_of_scope`), `count`. No learner id, no text (D43, D44). Written by a database trigger when a `tutor_answer` job completes refused | Aggregate only |
| `nb_audit_event` | Django-side audit (the reference `audit_events` stays for engine/legacy) | Append-only |

Record write guard (D23): `RecordRepository` is the only insert/update path for `records`; it enforces the content-kind allowlist and the key denylist from `decisions.md` D23, and every manager refuses `raw()`.

Privacy invariants (tests must assert these): no L2 table has a column for answer text, free-text explanation, elapsed time, or email besides `nb_account`; research export joins only on `learner_id`.

## Ported logic (target: `apps/learning/domain/`, pure Python, no Django imports)

| Reference function (`reference/tilwa/src/server/learning.ts`) | Python module | Test oracle |
|---|---|---|
| `bkt`, `deriveObjective` | `mastery.py` | `tests/learning.test.ts` cases → JSON vectors |
| `targetDifficulty`, `qmsCounts` | `selection.py` | same |
| `learningPath`, `publishedPrerequisiteSupport`, `lectureConcepts` | `path.py` | `tests/learning.test.ts`, `tests/prerequisites.test.ts` |
| `learningGain`, `examReadiness`, `nextReviewInterval` | `readiness.py`, `review.py` | `tests/learning.test.ts` |
| `catalog.ts` actions (faculty/major/course/study map/prerequisites) | `apps/courses` services | `tests/catalog.test.ts` |
| `dashboard.ts` (`advisorCaseload`, `instructorDashboard`, `conceptDetail`) | `apps/advisor`, `apps/instructor` | derived from fixtures, no oracle for exact numbers |

Golden-vector rule: a script `tools/extract_vectors.ts` runs the reference functions on fixed inputs and writes `tests/vectors/*.json`; Python tests assert equality. Where the reference reads `attempt` records with answer text, the port consumes `(is_correct, objective, timestamp)` only.

## Optimisation roadmap (after v1 works)

1. Typed `nb_course`, `nb_objective`, `nb_item` replace `records` kinds, with a one-off copy migration and a compatibility view for the engine.
2. Drop `tenant_id` and RLS only when the engine no longer needs them (the engine decides).
3. Retire `demo_workspaces`, `auth_sessions`, `demo_sis`.
4. Replace the generic `jsonb` evidence in `km_edges` with columns where queries justify it.
