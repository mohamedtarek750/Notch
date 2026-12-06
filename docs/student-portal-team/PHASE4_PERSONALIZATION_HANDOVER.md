# Phase 4: Personalization Handover (Checkpoint A)

## Status and scope

Phase 4 was implemented on the local branch `claude/student-portal-phases-4-7`, created from `main` at `6a24b51` (after PRs #38 to #40). Baseline verification found no other team changes since `e50b68d`. Nothing was pushed, merged or deployed. No migration was added, and no hosted database was read or written by this work.

Phase 4 makes the existing lecture learning page's explanation **personalized and structured**, using only the existing stateless tutor job (D13, D34, D44). No new page, table or model was added. The fixture-only Phase 7A/8AB modules (`learning_blocks.py`, `content_generation.py`, `learning_content.py` and others) remain fixture-only: none of their approval, revision or ranking policies has been approved for production, so they were not wired to live data.

## What changed

| Area | Change |
|---|---|
| Engine | New `engine/src/tutor-sections.ts`. When a job asks for it, the `tutor_answer` model schema adds a required `sections` array. The section kinds are a fixed, developer-owned list: `key_idea`, `step`, `example`, `common_mistake`, `summary`. `validateSections` accepts at most 8 sections. Each section needs non-empty text of at most 1200 characters and at least one citation, and every citation must be evidence actually given to the model. If anything is wrong, all sections are dropped and the existing plain cited answer is returned. A section is never invented or repaired. Only `purpose: "official"` objective explanations can be structured; questions in the chat stay plain text. |
| Job schemas | `tutor_answer.payload.json` gains optional `detail` (`brief`, `standard`, `detailed`) and `structured` (boolean). `tutor_answer.result.json` gains optional `answer.sections[]` (`kind`, `text`, `evidence_ids`) with `additionalProperties: false`. Older results remain valid. |
| Django | `TutorRequest` accepts `detail` (default `standard`) and `structured` (default `false`). `structured` is refused (400) outside official mode. `detail` and `structured` enter the job payload only when `structured` is true, so existing payloads and idempotency behaviour are unchanged. `check_tutor_result` now refuses (409) a result whose section citations are not a subset of the answer's checked citations, or a result with sections on a job that did not ask for them. |
| Frontend | `explanation-sections.ts` holds the pure section rules: known kinds only, cited, non-empty, with consecutive steps grouped. `ExplanationSections` in `explanation.tsx` renders headings and text only; React escapes every string, so no model HTML or script can run. The existing Personalize popover gains **Level of detail** and **Explanation language** (same as the interface, English or Arabic). "Return to default" resets all three settings. |
| Stale-response safety | Changing the style, detail or language aborts the request in flight and clears the shown answer. Starting a new request aborts the previous one. An explanation is never shown under settings it was not generated for. This was browser-verified; see below. |

## Academic and safety constraints kept

- **Explanations never establish mastery.** No explanation path writes a `MasterySnapshot` or a mastery-bearing event. The test `test_structured_explanation_never_touches_mastery` asserts unchanged snapshot and event counts after a structured explanation is requested and read. The existing `explanation_shown` event is still recorded only for a completed, non-refused explanation, and its shape is unchanged.
- **Grounding only.** Sections must cite evidence that the engine retrieved under the existing official-evidence rules (approved chunks, current published versions, `sendToModel` and `displayExcerpt` rights). Django re-checks every citation against the current release and rights before returning a result. With no authorized evidence the existing `no_evidence` refusal applies.
- **No executable content.** The model can only choose from five text section kinds. There is no HTML, markdown rendering, script or configurable component.
- **No raw provider output.** Students only see the validated `answer`/`sections` shape or the existing refusal and failure messages.
- **No invented thresholds.** `detail` is a presentation instruction to the model, not an academic parameter.

## Personalize choices: persistence

The level of detail and the explanation language apply to the current learning page and are not saved. The existing `PUT /me/preferences` contract stores only `presentation` and the other onboarding fields. Saving these two choices belongs to the Phase 6 preferences settings and is listed there.

## Tests

| Suite | Result |
|---|---|
| Engine unit tests (`tutor-style`, `tutor-consent`, new `tutor-sections`), run in the existing `notch-hosted:test` image | 10 passed, 0 failed |
| Backend full suite (`python -m pytest -q`) | 1580 passed, 20 skipped (the same 20 skips as on `main`) |
| Backend new tests in `apps/learning/tests/test_d43_events.py` | structured payload travels only for official objectives; document mode and unknown detail are refused; foreign or unrequested section citations are refused; mastery is untouched |
| Frontend `npm run typecheck` | clean |
| Frontend `npm test` | 136 passed, 0 failed (new: `explanation-sections.test.ts`, plus a tutor client test) |
| ESLint on changed frontend files, Ruff on changed Python files | clean |

## Browser verification

The screenshots are in [`phase4-screenshots/`](./phase4-screenshots/):

- `personalize-menu.png`: style, level of detail, explanation language, and Return to default.
- `structured-explanation.png`: a structured explanation with Key idea, numbered Steps and Common mistake, at desktop width.
- `structured-explanation-mobile.png`: the same at a 430px width.

How they were made: a local build of this branch read the published CET351 course from the hosted API using the demo student account. **Every non-GET request was intercepted in the browser**, so no AI call and no write reached the hosted service. The explanation shown is a **sample response** returned by the interception, not model output. The intercepted requests confirmed that the frontend sends `structured: true` with the chosen `detail`. They also confirmed that changing the level of detail clears the shown answer (0 sections remained afterwards).

## Live verification after deployment

After PR #41 was merged and deployed (Railway and Vercel, commit `9cf4b78`), the owner approved a live check. The demo student asked for the CET351 *Recall* explanation on the production site with `structured: true`. The job completed with no refusal and returned one `key_idea` section citing one approved evidence chunk, and the page rendered it as a section. The single section matches the student's saved presentation preference (short, which maps to the summary style). See `phase4-screenshots/live-structured-explanation.png`. The verification script made three model calls in total: the first two runs stopped reading early because of an unrelated page alert, but their requests had already been sent.

## Not verified

- Structured output for the longer styles (step by step, worked example) and for Arabic was not observed live.
- `engine/src/handlers.ts` was not type-checked: the engine has no `tsc` in the available images. Its new code is covered only by the unit tests of the pure module and the schema tests.
- Arabic structured output was not observed (sample data was English).

## Open items for the owner

- Approve, or not, one live AI call to check structured output quality after deployment.
- The fixture-only Phase 7A/8AB content-revision, approval and ranking policies still need academic approval before any of them can be used live. Phase 4 did not use them.
