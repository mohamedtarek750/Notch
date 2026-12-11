# Learning Studio Phase 3: teaching states, interrupt, graded checkpoints

Scope: Phase 3 of `LEARNING_STUDIO_PLAN.md`.
- Adds a server-owned teaching state machine.
- Lets a question interrupt a segment that is still being prepared.
- Adds graded checkpoints taken from the reviewed question bank.
- Carries the D-LS3 Egyptian Arabic choice to the tutor.
- No new page. The lecture learning page stays the Studio (D-LS6).

## What changed

### Teaching state (server)

`TeachingSession` gains two fields, added by migration `learning/0021`:
- `state`;
- `checkpoint` (JSON).

The migration sets existing sessions that already have a teacher turn to `explaining`. Every other session starts as `initializing`.

| State | Entered when | Actions accepted |
|---|---|---|
| `initializing` | session created, first segment pending | `continue` only |
| `explaining`, `demonstrating`, `exploring`, `awaiting_response`, `feedback` | a teacher segment completes (`segment_state`) | `ask`, `respond`, `continue`, `focus`, `return`, `interact`, `checkpoint`, `complete` |
| `assessing` | `checkpoint` opened a bank question | `checkpoint` (same delivery again), `return` (leave the question) |
| `remediating` | reserved for Phase 6 (diagnosis detour) | nothing |
| `completed` | `complete` | `ask`, `continue`, `return`, `checkpoint` |

How `segment_state` picks a teaching state from the segment:
- `respond` → `feedback`;
- a question that asks the learner to answer or reflect → `awaiting_response`;
- a worked example → `demonstrating`;
- experiment, predict-explain, investigate, or a composable canvas → `exploring`;
- anything else → `explaining`.

**The 409 contract.** Any action the current state does not accept returns `409` with code `invalid_transition`. While a segment is being prepared, only `ask` is accepted. A malformed body still returns `400`: for example, `checkpoint` or `complete` sent with extra fields.

### Interrupt

`ask` while a segment is pending:
- cancels that engine job, whether queued or already processing;
- clears the pending job;
- adds a system turn with kind `interrupted`;
- queues the answer to the question.

A job that has already finished cannot be cancelled. In that case the interrupt continues as normal.

In the browser, asking stays possible while a segment is pending, and the box is labelled *Interrupt with a question*. *Next segment*, *Try again*, the canvas and *Return* wait for the segment.

### Graded checkpoints

`checkpoint` delivers one question from the reviewed bank for the session's objective:
- It goes through the practice service, so the course consent check and the 404 for no or used-up questions apply unchanged.
- The session moves to `assessing`. Asking again returns the same delivery while it is unanswered.

The learner answers through the normal `/attempts` endpoint:
- the attempt is idempotent by `client_sequence`;
- each delivery accepts only one answer;
- each answer creates one mastery snapshot.

On the next read or action, `sync_checkpoint` sees the `answer_submitted` event and then:
- marks the checkpoint as answered, with `is_correct`;
- moves the state to `feedback`;
- adds a system turn with kind `checkpoint`.

The next `continue` tells the tutor only whether the answer was correct. The tutor is told to consolidate or re-explain, and **not** to reveal or discuss the scored item.

While the checkpoint is open, the teacher card shows:
- the question and a note that it counts toward mastery;
- *Leave the question* (`return`).

After the answer, the card shows the feedback and *Continue teaching*. It has no *Next question*: one checkpoint is one question.

After a reload, an answered checkpoint shows only its outcome. It never opens a second delivery.

*Finish this session* (`complete`) marks the session done. Teaching can resume later.

Written checkpoints remain unscored (D-LS5). This phase only adds bank items.

### Egyptian Arabic (D-LS3)

If the learner's onboarding chose `egyptian_arabic` and the session locale is Arabic, the tutor payload carries `dialect: "egyptian"`. The engine then adds an instruction to explain in Egyptian Arabic.
- The payload schema allows only that one value.
- Scored questions are not touched: they come from the bank as approved.

## Files

- `apps/learning/teaching.py`: states, transitions, interrupt, checkpoint open and sync, outcome in the continue prompt.
- `apps/learning/models.py`, `migrations/0021_teaching_session_state.py`.
- `apps/learning/api.py`: `dialect` in the tutor payload.
- `engine/schemas/tutor_answer.payload.json`, `engine/src/handlers.ts`: the dialect field and its instruction.
- Frontend:
  - `portal/learning/live-teacher.tsx`: state label, interrupt while waiting, checkpoint panel, finish.
  - `practice-card.tsx`: the `client`, `single` and `autoStart` options.
  - `teaching-timeline.ts`: `STATE_LABELS`.
  - `services/api-types.ts`, `api-client.ts`.
- Tests:
  - `apps/learning/tests/test_teaching_states.py`;
  - `engine/test/tutor-style.test.ts`;
  - `tests/studio-shell.test.ts`;
  - `tests/browser/live-session-studio.spec.ts`.

## Deliberate choices

- **No `step` server action.** Rereading earlier segments stays in the browser, as built in Phase 2.
- **`remediating` is reserved.** No action enters it yet. Phase 6 will use it for the diagnosis detour and return.
- **No new event types.** Checkpoint answers are ordinary practice attempts, so the existing `answer_submitted` event and mastery snapshot record them.

## Not verified

- The Egyptian Arabic output was not checked with real model calls. Only the payload and the instruction are tested.
- The live site has not been checked after deploy yet (migration 0021 runs on Railway at deploy).
- The browser test uses a mocked API. The server side is covered by the Django tests.
