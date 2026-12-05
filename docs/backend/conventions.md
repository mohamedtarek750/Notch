# API conventions

Applies to every endpoint in `openapi.yaml`. A worker that needs a different convention requests a contract change; it does not invent one.

## Transport and auth
- Base path `/api/v1`. JSON only (`application/json`), except material upload (`multipart/form-data`) and the research export (`application/x-ndjson`).
- Auth: Django session cookie + CSRF (D4). Unsafe methods send header `X-CSRFToken` taken from the `csrftoken` cookie; call `GET /auth/csrf` first.
- Timestamps: ISO 8601 UTC with `Z`. Dates (exam day): `YYYY-MM-DD`.

## Identifiers
- Their entities keep their string ids (`course:CET351`-style, as stored in `records.id`, `users.id`). Treat them as opaque, max 160 chars.
- Our entities (`nb_*`) use UUIDs (v4 as strings).
- `learner_id` never appears in a response to anyone except the learner's own `/me/data` and the pseudonymised export.

## Bilingual text
- Any human text is an object `{ "ar": "...", "en": "..." }` (schema `Bilingual`). There is no `Accept-Language` negotiation; the client picks the side.
- Database columns are paired `*_ar` / `*_en` (D11); serializers convert.

## Errors
Body: `{ "error": { "code": "<snake_case>", "message": "<English, for developers>", "details": { } } }`. Validation `details` maps field name → list of codes.

| HTTP | code | Meaning |
|---|---|---|
| 400 | `validation_error` | Body/query failed validation; `details` per field |
| 400 | `forbidden_field` | A key banned by D9 was sent (`answer`, `elapsed_ms`, `email`, `name`, …) |
| 401 | `unauthenticated` | No valid session |
| 403 | `csrf_failed` | Missing or bad CSRF token |
| 404 | `not_found` | Also used when the caller has no access to the resource (never 403 for scope) |
| 409 | `consent_required` | Learning write without active consent |
| 409 | `sequence_conflict` | Same `client_sequence` reused with different content |
| 409 | `not_published` | Action needs a published release/bank that does not exist |
| 409 | `conflict` | State conflict (e.g. job already in flight) |
| 413 | `file_too_large` | Upload over `MAX_UPLOAD_BYTES` |
| 422 | `rights_unconfirmed` | Upload without rights confirmation |
| 423 | `exam_protected` | Tutor blocked by an active protected exam (D16) |
| 429 | `rate_limited` | Requests per minute exceeded; `Retry-After` header |
| 429 | `budget_exceeded` | Daily model token budget used up |
| 502/503 | `provider_unavailable` | Model provider failed; safe to retry |
| 503 | `service_unavailable` | A required internal capability is not available (for example the erase hook before T-06); nothing was changed |

Implicit codes (apply to every operation even when `openapi.yaml` does not list them): `401 unauthenticated` on every operation without `security: []`; `403 csrf_failed` on every unsafe method; `404 not_found` on every operation with a path id or access scope; `400 validation_error` on every operation with a body or query parameters. The codes an operation lists are the specific extra ones.

Role mismatches inside a course return `404 not_found`. `403` is used only for CSRF and for staff-only endpoints hit by a non-staff user.

## Pagination and filtering
- List endpoints accept `limit` (default 50, max 200) and `cursor`; they return `{ "items": [...], "next_cursor": "..." | null }`. Cursors are opaque.
- Filters are plain query parameters named after the field (`status=queued`, `objective_id=...`). Sorting only where an endpoint documents `sort`.
- Unbounded lists are not allowed.

## Idempotency
- Learning writes: idempotent by (`learner_id`, `client_sequence`). Same sequence + same content → `200` with `duplicate: true` and the original result; same sequence + different content → `409 sequence_conflict`.
- Job-creating POSTs accept header `Idempotency-Key` (8–100 chars). The same key while a job is in flight returns the existing job (`200`), otherwise `202`.

## Jobs
Long work returns `202` with `{ id, kind, status }`; poll `GET /jobs/{id}`. Statuses: `queued`, `processing`, `completed`, `failed`, `cancelled`. Failures carry `error_code` from the error table above.

## Versioning and compatibility
- Additive changes (new optional field, new endpoint) are allowed within `v1` via a contract change. Removing or renaming anything requires a new version.
- Unknown request fields are rejected (`validation_error`), not ignored.

## Contract change process
1. A worker who finds a gap or conflict stops and reports it (see `AGENTS.md` §1 and §6) with the exact contract lines.
2. The manager forwards it to the CEO with a recommendation. No agent edits `docs/backend/*` unilaterally.
3. The CEO updates the contract; the commit message starts `docs(backend):` and names the decision id when one applies.
4. The manager then tells affected workers to rebase and re-run their tests.
