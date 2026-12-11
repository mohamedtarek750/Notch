# Learning Studio Phase 4: whiteboard and step reveal

Scope: Phase 4 of `LEARNING_STUDIO_PLAN.md`.
- Adds whiteboard drawings, display-only code, annotations and progressive (step-by-step) reveal to the teaching canvas.
- Keeps the board of each recent segment, so the session timeline can show it again.
- No new page.

## Design choice: additive fields instead of a separate v3 envelope

The plan proposed a `version: 3` canvas with a `steps[]` envelope. The plan also records the main risk: the model provider already refuses the connected v2 schema at times, and a deeper schema is refused more often.

So Phase 4 keeps the canvas at `version: 2` and the model output flat, and adds only optional fields and two kinds:

| Addition | Shape | Bounds |
|---|---|---|
| `reveal` on any component | integer | 0–5; 0 shows first. A board without `reveal` shows everything at once. |
| `note` on any component | string, an annotation drawn under the component | 1–160 chars, rendered as text |
| `code` component | `lines: string[]` | 1–12 lines of ≤ 160 chars, at least one non-blank. Shown as text and **never run**. |
| `diagram` component (whiteboard) | `shapes: [{shape: box\|circle\|note, label, x, y}]`, `arrows: [[from, to]]` | ≤ 8 shapes on a 6 × 4 grid, one shape per cell; labels ≤ 60 chars; ≤ 12 arrows between distinct existing shapes |

Notes on these fields:
- A slider keeps its own `step` field, its increment. That is why the reveal order has a separate name, `reveal`.
- Every component still needs evidence ids from the authorized set.
- The same rules are enforced in two places that must stay in step: the shared TypeScript validator (`Notch-Demo/shared/teaching-canvas.ts`, used by the engine) and the Django validator (`apps/learning/teaching_canvas.py`).
- Both the connected and the simple fallback generation schemas accept the new kinds.

## Server

- **Reveal progress.** `TeachingSession.reveal_step` is a new field, added by the additive migration `learning/0022`.
- **Responses** include `reveal_step` and `last_reveal_step`, the highest `reveal` on the current board.
- **The `reveal` action:**
  - with no index, it opens the next step;
  - with `index`, it jumps to that step, including back to 0 to replay;
  - it does not start a model job;
  - an index past the last step, or any extra field, returns 400;
  - like other teaching actions, it is refused with 409 while a checkpoint is open.
- **A new segment** resets `reveal_step` to 0.
- **Board history.** Each teacher turn stores the composable board it drew (`board`). Only the newest 8 boards are kept (`BOARD_HISTORY`); older turns lose their stored board but keep their text.
- **Tutor context.** The context sent with the next request now includes code lines, diagram labels and arrows, and the reveal order.
- **Tutor instruction.** The engine instruction now explains when to use reveal order, notes, code and the whiteboard.

## Browser

`teaching-primitives.tsx`:
- **Code** shows as a monospace block, always left-to-right.
- **The whiteboard** is an SVG:
  - box, circle and note shapes, with arrows between them;
  - cropped to the grid cells it uses;
  - always left-to-right, so positions match in Arabic;
  - labels are SVG text, never markup;
  - the accessible name lists every arrow, for example "Input x → Double".
- **Notes** appear under their component.

`live-teacher.tsx`:
- A board with reveal order shows the step count ("Board step 2 / 3") and these buttons:
  - *Reveal next step*;
  - *Show the whole board*;
  - *Replay from the first step*, once everything is shown.
- Progress is saved on the server, so a reload shows the same steps.
- When the learner rereads an earlier segment in the timeline, its stored board is shown read-only. Sliders are disabled there and nothing is sent.

Styling, in `learning-page.module.css`:
- revealed components fade in, with no animation under `prefers-reduced-motion`;
- light and dark tokens for the board;
- the whiteboard scrolls inside its card on narrow screens, so the page never overflows.

## Files

- Shared contract: `Notch-Demo/shared/teaching-canvas.ts`.
- Server:
  - `apps/learning/teaching_canvas.py`, `teaching.py`, `models.py`;
  - `migrations/0022_teaching_reveal_step.py`.
- Engine: `engine/src/handlers.ts` (instruction text).
- Frontend:
  - `portal/learning/teaching-primitives.tsx`, `live-teacher.tsx`;
  - `teaching-timeline.ts` (`revealedPrimitives`);
  - `learning-page.module.css`;
  - `services/api-types.ts`.
- Tests:
  - `apps/learning/tests/test_teaching_board.py`;
  - `engine/test/teaching-canvas.test.ts`;
  - `tests/studio-shell.test.ts`;
  - `tests/browser/live-session-studio.spec.ts`.

## Not verified

- No real model call was made. Whether the provider accepts the larger schema at the connected level, or falls back to the simple one more often, is not known.
- Whether the model chooses reveal order, notes, code or the whiteboard well is not known either.
- The live site has not been checked after deploy.
- The browser test uses a mocked API.
- Board drawings were checked visually in light and dark themes at desktop width, and the page width was checked at 390 px. They were not checked in Arabic.
