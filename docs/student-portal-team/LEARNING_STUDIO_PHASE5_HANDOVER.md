# Learning Studio Phase 5: interactive labs

Scope: Phase 5 of `LEARNING_STUDIO_PLAN.md`, under decision D-LS4.
- Adds two developer-built labs.
- The instructor enables each lab per published concept. Nothing is enabled course-wide.
- The labs appear inside the existing interactive teacher on the lecture learning page. No new page.

## The two labs

Both labs are plain, deterministic TypeScript in `Notch-Demo/shared/labs/`. They never call the model, and the same parameters always give the same frames.

| Lab id | What the learner changes | Frames |
|---|---|---|
| `function-derivative`: function and derivative explorer (Applied Math) | Function family (polynomial, sine, exponential), a, b, c, point x₀, starting h | 5 frames. h is halved each frame, so the secant slope approaches the derivative f′(x₀). |
| `activation-gradient`: activation function and gradient-step lab (Neural Networks) | Activation (sigmoid, tanh, ReLU, leaky ReLU), starting weight, input, target, learning rate, steps | One frame per gradient step. Each frame shows the weight, output, squared loss and gradient. The rule is w ← w − rate · ∂L/∂w. |

**Parameters.** `normalizeParams` controls every parameter before a lab runs:
- numbers are clamped to their range and snapped to their step;
- unknown keys are dropped;
- an unknown choice falls back to the default.

**Output.** Each frame holds series (for the plot), markers, readings, and a short sentence from `describe()` in English or Arabic.

## Instructor control (D-LS4)

**Storage.** Approvals are a new reference record kind, `lab_settings`:
- One course holds a list of `{conceptId, labId}` pairs, up to 400.
- Duplicate pairs and unknown lab ids are rejected by the schema.
- The record is append-only. Each save writes a new row, and the newest row is the current setting. So the repository needs no new raw SQL; the raw-SQL guard test is unchanged.

**API.** `GET` and `PUT` on `/api/v1/courses/<courseId>/labs`:
- Roles: course staff who may upload materials and review.
- `GET` returns the two labs and the concepts of the latest published graph, each with its enabled labs.
- `PUT` takes `{approvals: [{concept_id, lab_id}]}`:
  - it rejects a concept that is not in the published graph with 400;
  - it removes duplicates;
  - it saves inside a transaction holding the catalog lock;
  - it writes an audit event, `staff.labs_saved`, naming only the course.

**Instructor UI.** On Semester Preparation, under Concept Management → Published tree, a new "Interactive labs" card shows a table with one row per published concept and one checkbox per lab, and a "Save labs" button.

## Student side

- **Teaching responses** now include `labs`: the ids enabled for the session's concept, in a fixed order. When nothing is enabled, the list is empty.
- **The interactive teacher** shows "Labs from your instructor" with one toggle per enabled lab. The labs are hidden while a graded checkpoint is open and when revisiting an earlier segment.
- **The lab panel** has:
  - parameter controls: a select for each choice and a range slider for each number;
  - the plot, always left-to-right;
  - the readings, and a status line with the frame description;
  - Previous and Next frame buttons.
- **Nothing is sent to the server** while the learner changes parameters or steps through frames.
- **"Ask the teacher about this"** sends one ordinary `ask` action. Its text is the lab name, the current frame description and "Can you explain what this shows?", in the learner's language. The teacher answers it as a normal grounded question.
- Labs never change mastery and are never scored.

## Why there is no server-side parameter validator

Lab parameters never leave the browser. The only thing sent is the `ask` text, which already goes through the normal question path, with its length limit and grounding. So the server stores only which labs are enabled, not lab state.

## Files

**Shared labs**
- `Notch-Demo/shared/labs/`: `index.ts` (types, `normalizeParams`, helpers), `function-derivative.ts`, `activation-gradient.ts`, `registry.ts`.
- `Notch-Demo/frontend/services/labs.ts` re-exports them.

**Backend**
- `apps/reference/schemas.py`: `lab_settings` kind, `LAB_IDS`, `LabApproval`, `LabSettingsData`.
- `apps/reference/records.py`: `get_lab_settings`, `save_lab_settings`.
- `apps/staff/labs.py`: the read and save logic.
- `apps/staff/views.py`, `serializers.py`, `urls.py`: `LabSettingsView`.
- `apps/learning/teaching.py`: `session_labs`, and `labs` in the session response.

**Frontend**
- `features/student/portal/learning/lab-frame.tsx`: `LabPanel` and the plot.
- `features/student/portal/learning/live-teacher.tsx`: the lab toggles.
- `features/instructor/semester/lab-approvals.tsx`: the instructor card.
- `features/instructor/semester/live-semester.tsx`: the card under Published tree.
- `services/api-client.ts` (`labSettings`, `saveLabSettings`) and `services/api-types.ts`.

**Tests**
- `apps/staff/tests/test_labs.py` (10).
- `apps/learning/tests/test_teaching_labs.py` (1).
- `Notch-Demo/frontend/tests/labs.test.ts` (4): determinism, clamping, secant convergence, gradient-step rule, dead ReLU.
- Browser: two "Labs: …" tests in `live-session-studio.spec.ts`, and the new `live-lab-approvals.spec.ts`, added to the live Playwright config.

## Not verified

- Not tried on the live site. No model was called.
- The labs were checked in a desktop browser through the tests. I did not take screenshots at phone width. Phase 8 will review the lab panel in Arabic, at narrow widths and with a screen reader.
- `live-screens.spec.ts` already fails on `main`, because its mock does not answer `/academic-terms/current`. That is why the instructor test is in its own file. I did not change that spec.
