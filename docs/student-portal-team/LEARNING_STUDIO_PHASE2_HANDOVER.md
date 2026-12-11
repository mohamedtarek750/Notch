# Learning Studio Phase 2: Studio shell

Scope: Phase 2 of `LEARNING_STUDIO_PLAN.md`, covering collapsible panels, Focus Mode and the timeline UI.
- This phase is frontend only: no API, migration, model call or new page.
- The lecture learning page (`portal/learning/learning-page.tsx`) is the Studio, as D-LS6 requires.

## What changed

**Collapsible side panels.**
- The roadmap and the Chat/Content panel each have a *Hide* button. A hidden panel leaves a narrow rail with a *Show* button.
- The panels collapse independently.
- The choice is saved per learner in this browser under `notch.studio.layout.v1:<learner id>`. It is never sent to the server and never used as a learning signal.
- If browser storage is blocked, the layout still works for the current page view, held in memory.

**Focus Mode.**
- A *Focus Mode* button (`aria-pressed`) sits in the page's top line. It hides both side panels.
- Either panel can still be opened from its rail inside Focus Mode, so the tutor and lecture content stay one click away.
- Panels opened inside Focus Mode are temporary. Leaving Focus Mode restores the saved layout, which Focus Mode never changes.
- *Escape* leaves Focus Mode. If the Personalize panel is open, Escape closes that panel first.
- Focus Mode is not saved: a reload starts outside it.

**Session timeline.**
- Once the teacher has given more than one segment, the teacher card lists every segment in order:
  - the number;
  - what prompted it (introduction, next segment, answer to your question, feedback on your response, back to the objective);
  - the teaching approach.
- Choosing an earlier segment shows its text and sources again. This happens in the browser only, with no API call.
- While an earlier segment is shown, these are hidden because they belong to the latest segment:
  - the canvas;
  - the open teaching question;
  - the teaching actions.
- *Back to the latest segment* returns. Any new segment also returns the view to the latest one.

**Mobile (≤ 850 px).** Unchanged: the existing Roadmap / Learning / Chat tabs. The collapse and Focus Mode controls are hidden there.

## Files

- `portal/learning/studio-layout.ts`: saved layout parsing, open-panel rules and the browser-storage hook.
- `portal/learning/teaching-timeline.ts`: timeline entries and the "which segment is shown" rule.
- `portal/learning/learning-page.tsx`, `learning-page.module.css`: panel rails, toggles, Focus Mode.
- `portal/learning/live-teacher.tsx`: timeline and segment review.

## Tests

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| ESLint on the changed files | Clean |
| `npm test` (includes the new `tests/studio-shell.test.ts`, 5 tests) | 172 passed |
| `tests/browser/live-session-studio.spec.ts` (fixture API) | 3 passed |
| Browser files covering the learning page: `live-course`, `live-client`, `live-student-bank` | Same result as `main` without this change: 9 failed. These are old failures, not caused by this phase |

`studio-shell.test.ts` covers:
- malformed saved layouts;
- independent collapse;
- Focus Mode never changing the saved layout;
- timeline order and labels;
- stale segment reviews.

The new browser test covers:
- collapsing each panel;
- persistence across reload per learner;
- Focus Mode with the tutor opened from the rail;
- Escape;
- rereading an earlier segment without an API call, then returning.

The browser tests ran locally against the installed Chromium. The project's Playwright build expects a newer browser download, so a temporary config pointed at the installed one.

## Not done in this phase

- **Single-key keyboard shortcuts were not added.** Character-key shortcuts conflict with typing and with screen-reader keys (WCAG 2.1.4). Every control is a normal keyboard-reachable button, and Escape leaves Focus Mode.
- **The timeline is not stored on the server.** It reads the existing `turns` of the teaching session. Server-side `state`, `timeline` and the `step` action belong to Phase 3.
- **An earlier segment shows text and sources only.** The server keeps only the latest canvas, so older canvases cannot be shown yet.
- Not checked on the live site yet. The live check follows the merge and deploy.
