# Learning Studio Phase 1 — optional onboarding and preferences

Scope: Phase 1 of `LEARNING_STUDIO_PLAN.md` (decisions D-LS2 and D-LS3). No migration: answers stay in `nb_preference.onboarding_draft`.

## What changed

**Every question is optional (D-LS2).**
- `POST /me/onboarding/complete` no longer requires answers; an empty questionnaire completes with automatic defaults.
- The draft may carry `skipped: [question]`. Answering a question removes it from `skipped`; skipping a question clears its answer. A question cannot be answered and skipped at once (400).
- At completion, an emptied multi-select counts as skipped instead of blocking the student.
- In settings, resetting an answer ("Let NOTCH decide") clears the matching legacy preference (`lesson_language`, `ui_language` or `presentation`), and a legacy value never refills an answer the student reset.

**New questions.**

| Key | Choices | Effect today |
|---|---|---|
| `interface_language` | `english`, `arabic` | Sets `ui_language`; the student portal switches language on save |
| `learning_language` (existing, extended) | adds `egyptian_arabic` | Lessons start in Arabic (`lesson_language = ar`) |
| `activities` (multi) | `practice_questions`, `interactive_labs`, `tutor_conversation`, `visual_canvas`, `review_summaries`, `automatic` | Stored only |
| `guidance` | `recommended`, `balanced`, `independent` | Stored only |

**Onboarding page.**
- Five steps; *Continue* is always enabled. Unanswered questions on the step are saved as skipped.
- *Skip for now* completes onboarding with everything else automatic.
- A resumed questionnaire opens at the first step with a question neither answered nor skipped.

**Preferences page (`/student/st18`).**
- Saves with any number of unanswered questions.
- Each answered question has *Let NOTCH decide*; unanswered ones show "Not set: NOTCH decides".

## Deviation from the plan's contract

§6 proposed a new `explanation_language` key. The existing `learning_language` question already asks for the explanation language, so Egyptian Arabic was added to it instead of asking twice. Existing answers stay valid; no data changes.

## Not done in this phase

- **Egyptian Arabic is stored but not yet sent to the tutor.** Lessons start from Arabic. Sending the dialect to the model is a prompt change that needs model calls to verify, so it belongs with the teaching work (Phase 3). Scored questions are unaffected either way (D-LS3).
- `activities` and `guidance` are stored but not yet used. They feed the Studio and automatic personalization phases.
- The onboarding question texts remain English-only, as before.

## Tests

- Backend: new tests in `apps/accounts/tests/test_accounts.py`:
  - completing with no answers;
  - skip and answer round-trips;
  - projection of the new answers;
  - reset to automatic in settings;
  - eleven invalid-draft cases.
- Two existing assertions encoded the old "every answer is required" rule and were changed to the D-LS2 rule: the endpoint table, and the partial-completion step in the draft test.
- Frontend: `tests/onboarding-optional.test.ts` (question set, skip recording, un-skip and reset, lesson defaults for Egyptian Arabic).
