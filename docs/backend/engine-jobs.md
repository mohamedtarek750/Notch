# Engine contract: shared Postgres job table (D10)

The TypeScript engine (reference `src/server/{ai,knowledge,prerequisites,question-bank,ocr,sources,build-jobs}.ts`, plus `knowledge-graph-enginex/`) runs as a separate process against the same database. Django never imports it; the engine never serves end users.

## Who writes what

| Table | Django | Engine |
|---|---|---|
| `km_build_jobs` (existing) | insert `queued`, set `cancelled` | claim with lease, set `processing/completed/failed`, bump `failures`, `next_attempt` |
| `km_build_results`, `material_versions`, `evidence_chunks`, `chunk_embeddings`, `model_traces`, `records` of kinds `proposal`, `graph_release`-candidates | read | write |
| `nb_engine_job` (new, L2) for jobs the reference ran synchronously (tutor answer, question-bank draft, slide OCR) | insert `queued` with `payload`; read `result` | claim, write `result` / `error` |
| Everything `nb_*` else (events, mastery, consent, accounts) | read/write | **no access** |

The engine DB role (`notch_engine`) gets exactly those grants. A migration creates the role and grants; Django's role never has engine-only grants and vice versa. This is the guardrail that keeps the shared table from becoming a shared-everything database.

## `nb_engine_job`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid pk | |
| `kind` | text | `tutor_answer`, `question_draft`, `slide_ocr`, `prerequisite_extract`, `build_request`, `material_import` |
| `course_id` | text | |
| `requested_by` | text | `users.id` of the actor (no learner pseudonym) |
| `payload` | jsonb | Minimal context prepared by Django: course evidence ids, the question text, locale. **Never** learner history, names, or emails. Schema per kind in `engine-payloads.md` (task T-07) |
| `status` | text | `queued` → `processing` → `completed` / `failed` / `cancelled` |
| `lease_token`, `lease_until`, `next_attempt`, `failures` | – | Same semantics as `km_build_jobs` |
| `result` | jsonb | Written by the engine; validated by Django before use |
| `idempotency_key` | text | Unique among in-flight jobs per course |
| `error_code`, `error_message` | text | Set when `failed`; the message never contains content or personal data |
| `tokens` | integer | Model tokens used |
| `retain_until` | timestamptz | Purge time (D21: 24 h after completion for `tutor_answer`) |
| `created_at`, `updated_at`, `completed_at` | timestamptz | `completed_at` is set on every terminal status |

Claim query (engine): `UPDATE … WHERE id = (SELECT id … WHERE status IN ('queued','processing') AND next_attempt <= now() AND (lease_until IS NULL OR lease_until < now()) ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING …`.

Wake-up: Django issues `NOTIFY engine_jobs` after commit; the engine also polls every 5 s as a fallback.

## Latency for interactive jobs

`tutor_answer` is interactive. The API endpoint enqueues, then waits up to 25 s on `LISTEN engine_job_done` / short polling, and returns 202 with a `job_id` if it times out (client then polls `GET /jobs/{id}`). This is the cost of D10; if tutor latency is poor in measurement, the optimisation is a direct internal HTTP call for `tutor_answer` only. Decide with data, not now.

## Failure and safety rules

1. The engine reads policy from `policy_versions`; Django enforces permissions **before** enqueueing. The engine trusts no payload for authorisation.
2. Engine output is untrusted: Django validates `result` against a JSON schema per kind before storing or displaying.
3. A protected exam (`exam_sessions.protected = true, status = 'active'`) blocks enqueueing `tutor_answer` (HTTP 423).
4. Token budgets (`STAFF_DAILY_TOKEN_BUDGET`, requests/minute) are enforced in the engine from `model_traces`, and surfaced to Django as `failed` with `error_code = budget_exceeded`.
5. Secrets (`GEMINI_API_KEY`) live only in the engine's environment.
6. Cancelling is cooperative: Django sets `cancelled`; the engine checks between steps.
