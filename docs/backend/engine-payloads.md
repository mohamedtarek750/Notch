# Engine job payloads and results

Companion to `engine-jobs.md`. Table: `nb_engine_job`. Django validates every `result` against the schema below before using it (engine output is untrusted).

Common envelope (columns): `kind`, `course_id`, `requested_by` (`users.id`), `payload`, `result`, `status`, `idempotency_key`, `retain_until`.

**Retention (privacy):** `tutor_answer` jobs carry student question text. `retain_until = completed_at + 24 h`; a scheduled purge sets `payload = '{}'` and `result = '{}'` after that time and keeps only `kind, status, timestamps, tokens`. No other job kind contains learner text. `model_traces` (written by the engine) never store text.

Locale values: `ar`, `en`, `mixed`. All ids are the reference string ids.

## `tutor_answer` (interactive)

payload
```json
{
  "locale": "ar|en|mixed",
  "question": "string, 1..2000 chars",
  "strictness": "hints-only|hints-then-answer|answer-allowed",
  "course_ids": ["CET351"],
  "mastery_context": [{ "objective_id": "string", "band": "needs_support|developing|proficient|mastered" }],
  "preferences": { "presentation": "short|detailed|steps|example" },
  "style": "default|analogy|step_by_step|worked_example|real_world|summary",
  "objective_id": "string|null"
}
```
`mastery_context` carries current bands only, never history, names or emails. Django refuses to enqueue during an active protected exam (423).

result
```json
{
  "answer": { "text": "string", "locale": "ar|en" },
  "citations": ["evidence_chunk_id"],
  "refused": null,
  "tokens": 0
}
```
`refused` is `null` or `{ "reason": "out_of_scope|injection|exam_protected|no_evidence" }`, in which case `answer` is omitted.

## `question_draft`

payload
```json
{
  "objective_ids": ["string (1..3)"],
  "settings": { "kinds": {"choice":3,"critique":1,"open":0,"transfer":0}, "difficulty": {"easy":1,"medium":2,"hard":1}, "perConcept": 3, "styleNotes": "", "exemplars": [] },
  "plan": [{ "objective_id": "string", "kind": "choice|critique|transfer", "difficulty": "easy|medium|hard" }],
  "evidence_ids": ["evidence_chunk_id"]
}
```
`open` weight must be 0 in v1 (free-text items are deferred); Django rejects settings with `open > 0`.

result
```json
{
  "items": [{
    "objective_id": "string",
    "kind": "choice|critique|transfer",
    "difficulty": "easy|medium|hard",
    "prompt": { "ar": "", "en": "" },
    "options": [{ "id": "a", "text": { "ar": "", "en": "" } }],
    "steps": [{ "id": "s1", "text": { "ar": "", "en": "" } }],
    "key": "a",
    "feedback": { "ar": "", "en": "" },
    "evidence_ids": ["evidence_chunk_id"]
  }],
  "dropped": [{ "objective_id": "string", "reason": "plan_mismatch|invalid_citation|duplicate_option|invalid_key|missing_steps" }],
  "tokens": 0
}
```
`steps` only for `critique`; `key` is then the first wrong step id. Django re-runs the reference `checkItem` rules and stores accepted items as unapproved drafts (`records` kind `item`, `approved=false`).

## `material_import` (D29)

Parses an uploaded instructor file in the engine (reference `sources.ts`: PDF text extraction, page split, fingerprint, evidence chunks, OCR trigger). Django never parses uploads.

Flow: `POST /courses/{id}/materials` (instructor with `can_review`): Django checks size (`413 file_too_large`) and `rights_confirmed` (`422 rights_unconfirmed`), computes sha256, writes the bytes to `MATERIAL_UPLOAD_DIR/<upload_id>` (a volume shared with the engine; the engine role gets read access, Django write), enqueues the job internally, and answers `201` with a `Material` in status `processing` (the job id is not returned; the status flips when the job ends).
payload `{ "upload_id": "uuid", "course_id": "string", "file_name": "string", "content_type": "application/pdf|text/plain|text/markdown", "sha256": "string", "size_bytes": 0, "locale": "en|ar", "kind": "lecture|umbrella", "title": "string", "revision_of": "string|null", "source_key": "string|null", "rights_confirmed": true, "rights_reference": "string|null", "session_type": "lecture|tutorial|lab (optional)" }` (the metadata comes from the `MaterialUpload` form fields; the engine writes it onto `material_versions`). `session_type` is resolved by Django for lecture files and stored by the engine in `material_versions.metadata` next to `upload_id`; jobs queued before it existed omit it, and such material is read as a lecture
result `{ "material_version_id": "string|null", "duplicate_of": "string|null", "pages": 0, "chunks": 0, "ocr_pages_needed": [1, 2] }`
Rules: the engine checks `material_fingerprints`; on a duplicate it writes nothing new and returns `duplicate_of`. Otherwise it writes `material_versions`, `evidence_chunks`, `material_fingerprints`. Pages with no extractable text are listed in `ocr_pages_needed` and the instructor then triggers `slide_ocr` (max 8 pages per job). Retention (D45, replaces the earlier delete-on-completion rule): Django KEEPS the upload file when the job completes with a new `material_version_id`, so instructors can review pages against the original PDF; Django deletes it when the job reaches `failed` or `cancelled`, or when a `completed` job returned `duplicate_of` (that upload has no material of its own and the original's file is untouched), and a purge removes leftovers older than 24 h that no job references. File content and text never appear in job logs or `error_message`. Failure codes: `unsupported_type`, `parse_failed`, `too_many_pages` (limit `MAX_MATERIAL_PAGES`, default and ceiling 100, the reference limit).

## `slide_ocr`

payload `{ "material_version_id": "string" }`; the engine chooses the sparse pages itself (max 8 per job)
result `{ "pages": [{ "page": 1, "chunk_id": "string" }], "tokens": 0 }`
The engine writes `evidence_chunks` with `status='pending'`; Django reads the ids and changes only the review status through `review_evidence_page` (D35).

## `prerequisite_extract`

payload `{ "lecture_source_key": "string", "lecture_only_allowed": false, "recheck_published": false }`
result `{ "proposal_id": "string", "quality": { "extracted": 0, "dropped": [{ "reason": "string" }] }, "tokens": 0 }`
The engine writes the proposal as a `records` row; instructors review edges through `POST /courses/{id}/knowledge/edges/review`.

## `build_request` (D24)

Creates or retries a row in `km_build_jobs`. The engine runs the reference `changeJob` logic (`build-jobs.ts`): validates the documents, computes `request_key` (sha256 over material hashes and reference snapshot, cross-course sibling releases for rechecks), reuses an in-flight or completed job with the same key, otherwise inserts a `queued` row.

payload `{ "action": "create|recheck-lecture|retry", "document_ids": ["string"], "lecture_id": "string", "job_id": "uuid", "locale": "en|ar" }` (`document_ids` for create, `lecture_id` for recheck-lecture, `job_id` for retry)
result `{ "build_job_id": "uuid", "reused": false }`
Django never computes `request_key` and never expands a recheck.

## Knowledge build jobs (`km_build_jobs`, existing table)

Rows are inserted by the engine (via `build_request`, D24). Django only sets `cancelled`, writing status alone. `hide` and `restore` (reference history markers) are deferred.

## Failure codes (in `error_code`)

`budget_exceeded`, `provider_unavailable`, `provider_quota`, `invalid_result`, `cancelled`, `evidence_missing`, `forbidden`, `invalid_request`, `internal_error`, and for `material_import`: `unsupported_type`, `parse_failed`, `too_many_pages`. Tutor jobs can also fail with `consent_required` (terminal) or `consent_unavailable` (bounded worker retry).

Django sets the immutable tutor job fields `authorization_tenant` and `consent_version`. They bind the worker lookup and never substitute for checking the authoritative consent record. The worker checks the job claim, tenant and configured current form through `nb_tutor_consent_valid` before generation and embeddings. The engine role has execute-only authorization access.
