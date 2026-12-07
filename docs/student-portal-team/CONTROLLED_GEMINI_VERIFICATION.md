# Controlled CET451 verification handover

This procedure is opt-in for the isolated local test environment. It makes no request by itself. Normal production behavior is unchanged when the environment flags are unset.

## Academic source staging

Run Django and the engine with `NOTCH_REQUIRE_MATERIAL_REVIEW=1`. In this mode the upload API requires an explicit `rights_confirmed=true` and a nonempty `rights_reference`; the engine imports readable chunks as `pending`, leaves model/display rights false, and does not auto-publish imported or OCR revisions. An authorized instructor reviews chunks using the existing `reviewMaterialChunks` workflow, then publishes through the existing Django material-publish endpoint. Publication requires an approved chunk and an explicit rights assertion in the import job. Confirm the source-use rights before submitting that assertion. The preexisting automatic path remains the default when this flag is unset.

Review-only local files: `var/academic-fixtures/d2l-first-edition/`. The combined `cet451-d2l-selected.md` is the single umbrella upload candidate. It contains 14 first-edition official sections, 212,710 bytes, and 121 chunks through `splitUmbrellaText`; 565 potential embedding pieces would require 12 external embedding requests if every chunk is approved. The original Lecture 3 is 37 pages and 2,123,860 bytes; its local parser yields four pages below the 60-character OCR threshold and two concept-extraction batches at the 9,000-character limit. Academic review may reduce the selected reference scope and therefore change later counts.

## Aggregate request guard

Set `NOTCH_GEMINI_SINGLE_ATTEMPT=1`, `NOTCH_CONTROLLED_BUDGET_FILE` to a local, Git-excluded JSON ledger, and `NOTCH_CONTROLLED_STAGE=academic` or `teaching` for the engine process. The ledger must contain `{ "academic": { "limit": 0, "entries": [] }, "teaching": { "limit": 0, "entries": [] } }` initially. Replace zero limits only after the corresponding numerical request ceiling is approved. Do not store keys or source text in the ledger. Set the file's Windows ACL to the operator account only.

Start the worker with `node --import tsx --import ./src/hooks/register.mjs src/main.ts --controlled-once` from `engine/`; do not run `--once` or the permanent worker with a budget file. Each invocation processes at most one engine job, one build step, or one confidence job. Academic and teaching queues are separate. The Gemini gateway reserves one ledger entry **before** every generation, OCR or embedding HTTP call, and counts failed attempts. The SDK and application retry/fallback guard remains active. The ledger records available input, output and total token metadata, but it does not enforce a dollar ceiling: compare actual usage and current provider prices manually after each invocation before proceeding. A crash leaves the reserved entry counted as attempted. A concurrent or malformed ledger fails closed.

## Staged sequence

1. **A: Parse and review sources.** Parse Lecture 3 and the selected textbook file locally. Import with the staged-review flag and explicit source-rights assertions only after permission is confirmed. Review every usable chunk; retain unreadable pages quarantined. OCR is optional and is one potential model call for the four currently sparse lecture pages, followed by separate instructor review of its revision.
2. **B: Concept extraction.** The 37-page lecture currently packs into two 9,000-character batches. Start with a two-request academic limit only after the lecture is approved; inspect the resulting concepts and token usage before raising a subsequent limit. The reference supports prerequisites and must not introduce lecture objectives.
3. **C: Relationships.** Calculate link-group count from the approved concept proposal (groups of three, with a possible second pass). Approve a new academic request increment and process one build step at a time.
4. **D: Confidence and approval.** Calculate score batches from the actual concept count (20 concepts per batch). Review scores and approve the academic proposal through existing instructor workflows.
5. **E: Publish.** Publish the reviewed graph using existing authorization. No provider request is required for this action.
6. **F: Questions.** Select released objectives, calculate one generation request per selected concept and any required embeddings, then approve drafts through the existing Question Bank workflow.

Keep academic processing below the proposed $0.25 manual ceiling only after user approval. Keep the interactive teaching ledger separate: proposed maximum five external requests including retrieval embeddings, 32,000 input and 8,000 output tokens, and a $0.05 manual spending stop. These numbers are proposals, not permission to make a request. Before each invocation, inspect queued jobs and remaining ledger entries, and stop on unexpected work or unknown usage. Never run the permanent worker with the Gemini key during controlled verification.
