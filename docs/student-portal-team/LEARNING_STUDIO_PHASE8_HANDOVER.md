# Learning Studio Phase 8: analytics events, Arabic right-to-left and accessibility pass

Scope: Phase 8 of `LEARNING_STUDIO_PLAN.md`, the last phase.
- Three new learning events (B9).
- A right-to-left check of the Studio in Arabic.
- An accessibility pass over the teacher, labs, prerequisite check and personalization settings.
- No new page.

## The three events (B9)

They go into `nb_interaction_event` like every other learning event, through one endpoint: `POST /api/v1/courses/<course>/learning/studio-events`.

That means they get the same treatment as existing events:
- consent is required (`409 consent_required`);
- `client_sequence` makes them idempotent (a repeat returns `duplicate: true`; different content under the same sequence is a `409`);
- they are append-only;
- they are removed by learner erasure and included in the research export.

| Event | Payload (all keys required, nothing else allowed) | Sent when | Server checks |
|---|---|---|---|
| `teaching_checkpoint` | `teaching_session_id`, `delivery_id` | A teaching action opens a new graded checkpoint. | The session is the learner's own, in this course, and `delivery_id` is its open checkpoint. `objective_id` is taken from the session. |
| `lab_interaction` | `teaching_session_id`, `lab_id`, `action` (opened, used, asked) | The learner opens a lab; first changes one of its controls or frames (once per opening); asks the teacher about it. | The session is the learner's own, and the lab is enabled by the instructor for the session's concept. |
| `preference_changed` | `preference` (style, detail, language), `value` | The learner changes a value in the lesson's Personalize menu. | The value belongs to that preference: the five styles or "default", the three detail levels, or en/ar. |

**What the events never carry:** text, answers, slider or parameter values, frames, times, or durations.
- The request serializer rejects any other key with `forbidden_field`.
- The database `CHECK` (migration `learning/0024`) allows only the keys above for each type, and still rejects unknown types.
- The browser client sends only the contracted keys, whatever it is given (unit test).

`teaching_checkpoint` deliberately has no outcome. The result stays on the `answer_submitted` event for the same delivery. Join on the delivery id to see how teaching checkpoints went.

### Off until the privacy review

The plan allows these types only after a privacy review (B9). So the server records them only when `STUDIO_EVENTS=on` is set in the environment. The default is off.

While the setting is off, the endpoint still runs every check (shape, consent, ownership, enabled lab), then answers `200 {"recorded": false}` and writes nothing. The browser sends the events either way and ignores the answer.

To enable them after the review approves, set `STUDIO_EVENTS=on` on the Railway service. No code change or deploy of new code is needed.

The JSON Schema in `docs/backend/schemas/event-payload.schema.json` and the list in `docs/backend/event-schema.md` describe the three types.

## Arabic right-to-left

The Studio already took its direction from the portal language (`html[dir=rtl]`). The pass checked, in the browser, that in Arabic:
- the teacher, its prerequisite offer, its labs and the Personalize menu show their Arabic labels;
- plots and lab readings stay left to right (`dir="ltr"`) inside the right-to-left page;
- the page does not scroll sideways;
- on the Settings card, counts and dates stay left to right.

Fix: on the Settings card, the count and date cells were `dir="ltr"` cells. That aligned them against the Arabic column headers. They are now left-to-right isolates (`<bdi dir="ltr">`) inside cells that follow the page direction.

## Accessibility pass

- **Lab sliders had no accessible name** (real defect, fixed). Each control sat in a `<label>` that also contained an `<output>`. A label without `for` names its first labelable child, which was the `<output>`, so screen readers announced the sliders and selects without a name. Each label now points at its control with `htmlFor`. The browser test checks the slider's computed name.
- **Settings status message.** It was inserted together with its text, which some screen readers do not announce. The `role="status"` element is now always present and only its text changes.
- **Settings table.** It is named by its heading (`aria-labelledby`).
- **A shared check in the Arabic browser tests.** It fails if any button, input, select or switch in the teacher region or the Personalize dialog has no name. The prerequisite offer is declined with the keyboard, and a lab slider is moved with the arrow keys.

## Tests

| Test | Covers |
|---|---|
| `apps/learning/tests/test_studio_events.py` (9 tests, 19 cases) | off by default; payloads and duplicates; rejected shapes; forbidden text and duration; ownership and enabled-lab checks; another learner's session; consent; the database `CHECK` |
| `tests/api-client.test.ts` | only contracted keys are sent |
| `tests/browser/live-session-studio.spec.ts` | the Labs test checks the four lab events and their keys; the Teaching states test checks the checkpoint event; new: Arabic teacher, labs and offer; Arabic Personalize events |
| `tests/browser/live-personalization.spec.ts` | new: Settings in Arabic |

## Not verified

- Not tried on the live site.
- Events have not been recorded in production; the setting is off.
- The privacy review itself (B9) is not done. It is the owner's decision, and the events stay off until then.
- Instructor lab approvals in Arabic: their checkboxes already have `aria-label`s, but the screen was not checked in Arabic.
- No automated accessibility scanner (such as axe) was added; the check is the named-controls test above plus the manual review.
- Real screen readers were not used.
