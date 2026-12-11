# Learning Studio Phase 6: a prerequisite check from the teaching session

Scope: Phase 6 of `LEARNING_STUDIO_PLAN.md`, under default B7.
- When a learner keeps getting graded checkpoints wrong, the teaching session offers a short check of a prerequisite.
- The check is the existing diagnosis episode (`apps/learning/diagnosis.py`).
- The learner can accept, decline, or come back at any time, and returns to the same teaching step.
- No new page.

## When a check is offered (B7)

**The rule.** A check is offered after **2 independent wrong answers** to this session's graded checkpoints (`DETOUR_AFTER = 2`).
- "Independent" means the answer was submitted without a hint. Each checkpoint turn now records `independent` from the attempt event.
- Turns saved before this phase have no such flag and are not counted.
- After a decline or a return, the count starts again: two more independent wrong answers are needed before the next offer.

**When it is not shown.**
- While a graded checkpoint is open.
- While a teacher segment is being prepared.
- When no prerequisite warns.

**Which prerequisite.** The same advice the page already uses:
- the readiness remediation target when there is one;
- otherwise the most serious warning (significant, then minor, then too little evidence), shallowest first, then weakest.

**Policy.** Diagnosis keeps policy `d43-provisional-1`, and this phase adds no new cutoff. The open items in `diagnosis.UNRESOLVED` are still open. Reactive checks are now actually used, so they need academic review.

## Server

**Session state.** `TeachingSession.detour` is a new JSON field, added by the additive migration `learning/0023`. It holds:
- the check: its episode id and prerequisite;
- `return_state`, the teaching state to return to;
- `handled_after`, the wrong-answer count at the last decline or return.

**Responses** include `detour`:
- `{status: "offered", prerequisite, wrong_answers}` when a check is offered;
- `{status: "active", episode_id, prerequisite}` during the check;
- otherwise `null`.

**The `detour` action** takes only `decision`, one of `accept`, `decline` or `return`. Any other field returns 400, and `decision` on any other action returns 400.
- **accept** (needs an offer, otherwise 409):
  - starts a check with trigger `reactive` for the session's objective, or resumes an open check of the same prerequisite;
  - this uses the same `open_episode` function as `POST /learning/diagnosis`, now shared;
  - the session moves to `remediating`.
- **decline** (needs an offer, otherwise 409): writes a status turn and keeps the lesson where it is.
- **return** (only while `remediating`, otherwise 409):
  - closes a still-open check as a learner exit, so no outcome is invented;
  - restores the saved teaching state.

**While remediating** the only allowed action is `detour`. Every teaching action returns 409.

**Returning on its own.** When the check closes on the lecture page (finished, left, or ended because the course was updated), the next read of the session returns to the lesson by itself (`sync_detour`).

**The next segment.** After a return, the teacher is told which prerequisite was checked and the result in plain words: showed a gap, showed no gap, inconclusive, or left before a result. It is asked to resume the same step and not to discuss scored items.

## Browser

**Live teacher:**
- An offer card, "A short check may help". It names the prerequisite and has "Check the prerequisite" and "Keep learning here".
- During the check:
  - a "Checking a prerequisite" card with "Back to the lesson now";
  - the teaching controls, board reveal and labs are hidden;
  - the canvas cannot be changed.
- The page tells the teacher when evidence changes, and the teacher then reads its session again. That is how a check closed on the page brings the teacher back.

**Lecture page:**
- The existing check panel shows the reactive check, because it is the open check for this goal.
- "Return" on a check started from the teacher goes back to the explanation step.

**Status turns** in the teaching conversation now read in the learner's language: interrupted, checkpoint answered, check started, declined, came back.

## Files

**Backend**
- `apps/learning/models.py`; `apps/learning/migrations/0023_teaching_detour.py`.
- `apps/learning/teaching.py`: `wrong_checkpoints`, `detour_prerequisite`, `detour_offer`, `detour_data`, `finish_detour`, `sync_detour`, `act_detour`, the transitions, and the `independent` flag.
- `apps/learning/diagnosis.py`: `open_episode`, extracted from `DiagnosisView.post` with the same behaviour.

**Frontend**
- `services/api-types.ts` (`TeachingDetour`), `services/api-client.ts` (`decision`).
- `features/student/portal/learning/live-teacher.tsx`, `learning-page.tsx`, `teaching-timeline.ts` (`statusText`).

**Tests**
- `apps/learning/tests/test_teaching_detour.py` (7): the offer rule, decline, accept and return, returning on its own, resuming an open check, validation, and the real `independent` flag.
- `test_teaching_states.py`: two Phase 3 tests said remediating accepts nothing until Phase 6. They now check the defined rule: only `detour` is allowed, and teaching actions still return 409.
- Browser: three "Detour: …" tests in `live-session-studio.spec.ts`.
- Unit: `statusText` in `tests/studio-shell.test.ts`.

## Not verified

- Not tried on the live site. No model was called; the teacher prompt after a return was checked only as text.
- The B7 count of 2 is the plan's default; the academic policy owner has not confirmed it.
