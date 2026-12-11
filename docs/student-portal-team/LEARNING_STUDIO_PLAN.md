# Adaptive Learning Studio — audit and plan before implementation

Status: **approved plan** (owner decisions of 2026-12-11 below). No code, migration, deployment or model call was made for this document. It answers §19 of the Learning Studio brief.

## Owner decisions (2026-12-11)

The proposed defaults in §3 are approved, with these exact decisions. Where a decision below differs from a default, the decision wins.

| # | Decision |
|---|---|
| D-LS1 Learned preferences | Store **counts of explicit student choices only**: language switches, explanation styles and chosen activities. Do not log study durations, do not use raw answers as preference signals and do not infer learning styles. |
| D-LS2 Onboarding | **Every question is optional.** A missing answer means `automatic`. Students can change preferences later. |
| D-LS3 Egyptian Arabic | Allowed for explanations, tutor conversations, hints and clarification. **Scored questions stay in their approved language (Arabic or English)** with no dialect rewriting. Students may still ask the tutor about a scored question in Egyptian Arabic. |
| D-LS4 Labs | Applied Mathematics: function and derivative explorer. Neural Networks: activation-function and gradient-step lab. **Each is enabled per concept by the instructor**; never automatically across a course. |
| D-LS5 Written answers | Written checkpoints stay **unscored** until an instructor-approved rubric and review process exist. They may give formative feedback. |
| D-LS6 Studio location | Evolve the existing lecture learning page into the Studio. **No new page.** |
| D-LS7 First priority | Fix and test the question-generation bug (Phase 0) before checkpoints. Preserve existing question IDs and concept mappings. |

Architectural rules that apply to every phase:

- Mastery and prerequisites remain the adaptation engine; presentation preferences are secondary.
- Scored questions come only from the reviewed question bank.
- The model's teaching-canvas output stays flat; the server builds the structure.
- Every generated explanation stays grounded in approved course material.
- Instructors control labs, checkpoints and scored content.
- No additional logging that breaks the approved data restrictions.
- **One pull request per phase.** The next phase starts only after the previous PR is reviewed.

Baseline: `main` at `40fe9d5` (after PR #58). The two `codex/*` branches are fully merged (0 commits ahead of `main`). Live site: Vercel frontend, Railway API and engine, Neon database `old-river-91735225`.

## 1. Current-state audit

The brief largely describes work that already exists. Each row says what is live, what exists only as tested fixtures and what is missing.

| Brief section | Live in production | Fixture-only (tested, no production entry point) | Missing |
|---|---|---|---|
| §2 Onboarding | 7-question, 4-step questionnaire, resumable draft, completion timestamp (`apps/accounts/onboarding.py`, `accounts/0007`, `features/student/live/onboarding.tsx`); shown once | — | Interface-language question; Egyptian Arabic; activities separate from format; recommendation-vs-independence question; **skip** (every answer is required today) |
| §3 Preferences | Edit all answers at `/student/st18`; lesson defaults from saved answers; per-lesson Personalize override (style, detail, language) that is not saved | `preference_evolution.py`, `presentation_ranking.py`, `effectiveness.py` (explicit learner decisions, ranking, synthetic effectiveness) | Inferred signals, insights, auto-personalization on/off, locks, reset |
| §4 Adaptive learning | Knowledge tracing and mastery bands (`learning/domain/tracing.py`, `mastery.py`, `bkt.py` comparator), D43 readiness, prerequisite warnings, `learning/next`, routing decisions | — | Course-level diagnostic placement for cold start (no placement exists; unassessed concepts stay "not assessed") |
| §5 Home | Personalized welcome, next recommended activity with reason, resume, learning-at-a-glance (Phase 2B, 6) | — | Minor: reason text is generic when no practice recommendation exists |
| §6 Studio layout | Lecture learning page: left roadmap, centre learning, right Chat/Content tabs; mobile tab switcher (`portal/learning/learning-page.tsx`) | — | Independent collapse of side panels, Focus Mode, previous-activity navigation inside the page |
| §7 Living Canvas | Interactive teacher canvas v1 (cited step flow) and v2 (≤6 primitives: plot, graph, array, table, matrix, expression, slider; bounded variables and bindings recomputed deterministically in the browser) — engine `teaching-canvas.ts`, backend `teaching_canvas.py`, shared `Notch-Demo/shared/teaching-canvas.ts`, renderer `teaching-primitives.tsx` | `learning_blocks.py`, `learning_content.py`, `content_generation.py`, `activity_runtime.py`, `learning_journey.py` (block registry, revisions, activity runtime) | Code blocks, annotations, progressive reveal, predict-and-reveal, embedded checkpoints, alternative-explanation switch, session timeline |
| §8 Whiteboard | `active` and `highlighted` flags on primitives | — | Shapes, arrows, labels, annotations, step reveal, board history |
| §9 Labs | Slider-driven bound variables only | Fixture activity runtime | Parameter-driven deterministic simulators (none exist) |
| §10 AI-guided teaching | Teaching session with strategy (direct, step-by-step, worked example, inquiry, predict-explain, experiment, Socratic), next action, informal question; actions ask, respond, continue, focus, return, interact; resume across days; kept for the academic term | — | Interrupt while a segment is being prepared; formal state machine; MCQ inside the session |
| §11 Grounded tutoring | Official/document tutor purposes, RAG over approved current material with citation re-checks, consent, protected exams, out-of-scope refusal | — | Student source viewing (APPROVED_DECISIONS §3 is pending policy) |
| §12 Assessment | Approved bank, server-side keys, one answer per delivery (DB constraint), client-sequence idempotency, assistance rule; informal teacher answers never touch mastery | — | Scored written responses (no rubric or review workflow exists) |
| §13 Remediation | Durable diagnosis episodes: diagnose → remediate → reassess → return; two-level limit; exit always allowed (Phase 5) | — | Reactive trigger (API accepts it, page always starts proactive); detour offered from inside the teaching session |
| §14 Orchestration | Teaching actions with pending job, validation and fallback | Fixture activity transitions | Explicit state enum and transition table |
| §15 Visual identity | Tokens `app/notch-tokens.css`, type `app/notch-type.css`, logos `public/brand/`, shadcn-based `components/ui`, dark/light, RTL, reduced-motion rules | — | Studio-specific components |
| §16 Instructor | Ownership of materials, concepts, prerequisites, bank; analytics, at-risk, content gaps, tutor audit | — | Lab approval per concept (needed by §2 of APPROVED_DECISIONS) |
| §17 Analytics | Append-only `nb_interaction_event` with D9 minimal whitelist (answer, hint, resource, review, diagnosis outcome, warning, explanation shown), consent gate, withdrawal policies, research export | — | Event types for teaching, lab and preference changes (need privacy review) |

## 2. Gap analysis

Ordered by the brief's §18 priorities.

1. **Onboarding v2** — small. Extend choices and allow skipping. No migration: answers live in the existing JSON draft.
2. **Automatic personalization** — medium, **blocked on policy**. The fixture modules exist but their ranking and approval rules were never approved (APPROVED_DECISIONS §2). The brief asks for study-session patterns, while the approved contract forbids new duration or raw-answer logging. These conflict and must be resolved first.
3. **Studio shell and Focus Mode** — small, frontend only. Collapse state per learner in browser storage.
4. **Grounded teaching** — already live. Work left: interrupting a pending segment, the state machine, a timeline.
5. **Structured components** — medium. Canvas v3 adds `code`, `annotation`, `reveal` steps and an `alternative` switch. Risk: the provider already refuses the connected v2 schema (level 0) and falls back. A bigger generation schema will be refused more often, so v3 must keep the generation schema flat and move structure into the server.
6. **Whiteboard** — medium, part of canvas v3.
7. **Visual storytelling** — falls out of step reveal and the timeline.
8. **Labs** — medium per lab. Developer-built deterministic simulators, referenced by registry id and parameters, never generated code.
9. **Embedded assessment** — small. Reuse `practice/next` and `/attempts` inside the session for scored MCQs. Written scored answers are deferred until a rubric policy exists.
10. **Remediation from the session** — small to medium. Offer an episode as a detour, keep the teaching session, return afterwards.
11. **Session persistence** — mostly done; add the state and detour fields.
12. **Bilingual polish** — Arabic RTL of the teacher was never verified live.

## 3. Dependencies and blockers

| # | Blocker or decision | Why it blocks | Proposed default |
|---|---|---|---|
| B1 | Which inferred signals may be stored | Brief §3 vs APPROVED_DECISIONS §2 ("no new raw answer, duration or prompt logging") | Resolved by D-LS1; counts are per learner, no timestamps finer than a day, deleted with erasure |
| B2 | Skippable onboarding | Today completion requires every answer | Resolved by D-LS2 |
| B3 | Egyptian Arabic explanations | Model output quality not verified; assessment items exist only in English/Arabic | Resolved by D-LS3 |
| B4 | Which labs, for which published concepts | APPROVED_DECISIONS §2: the first live simulation needs a real released objective and authorized material | Resolved by D-LS4 |
| B5 | Who approves a lab for a concept | Instructor ownership (§16) | Instructor toggles "lab available" per concept in Concept Management; stored as an approved record in the existing knowledge records |
| B6 | Scored written responses | No rubric or review workflow | Resolved by D-LS5 |
| B7 | Diagnosis parameters still unresolved (`diagnosis.UNRESOLVED`) | Reactive detours would use them more often | Keep `d43-provisional-1`; add reactive trigger only after ≥2 independent wrong answers in the session on the same objective, as a proposal for approval |
| B8 | New page or route | AGENTS.md: no new pages unless the owner asks | Resolved by D-LS6 |
| B9 | New event types | D9 minimal events | Add `teaching_checkpoint`, `lab_interaction`, `preference_changed` only after privacy review; none carry text or duration |
| B10 | Question bank coverage | The `stale_source` generation bug leaves 9–11 concepts per course without practice items, so embedded checkpoints are missing there | Fix first (separate PR). Cause: "Retry failed concepts" built the plan from settings read back from jsonb (key order easy, hard, medium); the reference plans in schema order (easy, medium, hard), so the engine refused every retry as `stale_source` |
| B11 | Hosting limits | Free Neon tier (suspends on idle; quota) and Gemini 503 and rate limits | Keep polling at the current 1.5 s only while waiting; no background generation from the Studio |

## 4. Proposed architecture

No parallel stores. Everything extends existing owners.

```mermaid
flowchart LR
  subgraph Frontend[Next.js student portal]
    Shell[Studio shell: navigator · canvas · tutor · focus]
    Canvas[Canvas renderer v1/v2/v3 + lab registry]
  end
  Shell --> API[Django API]
  API --> Teach[teaching.py: session + state machine]
  API --> Learn[readiness · next · practice · attempts · diagnosis]
  API --> Pref[accounts: onboarding + personalization]
  Teach --> Jobs[nb_engine_job]
  Jobs --> Engine[TS worker: tutor_answer, teaching schema, canvas validation]
  Learn --> Trace[tracing + mastery snapshots]
  Teach -. checkpoint uses .-> Learn
  Teach -. detour uses .-> Learn
  Pref -. defaults .-> Teach
```

- **What to learn** stays in `learning` (readiness, next, diagnosis, tracing). **How to present** stays in personalization and teaching. The teaching session never writes mastery; it calls the existing practice and attempt services for scored checkpoints.
- **The AI proposes, the server decides.** The model returns a strategy, next action, canvas and optional checkpoint request. Django validates the transition and decides whether a checkpoint is a scored bank item.
- **Labs** are deterministic TypeScript modules in `Notch-Demo/shared/labs/` with a Python parameter validator. The model may only reference `{lab_id, params}`.

## 5. Data ownership and migration impact

| Change | Table | Migration | Owner |
|---|---|---|---|
| Onboarding v2 choices, skips | `nb_preference.onboarding_draft` (JSON) | none | accounts |
| Inferred signals, auto toggle, locks | new `nb_preference_signal` (learner, signal, value, count, last_day) and two columns on `nb_preference` | additive, erasure function updated | accounts (after B1) |
| Studio state, detour, timeline | `nb_teaching_session`: `state`, `detour` (JSON), `timeline` (bounded JSON) | additive | learning |
| Lab approval | existing knowledge records (new record kind) | none if a record kind suffices | knowledge |
| Events | `nb_interaction_event` new types | none (whitelist and JSON schema change) | learning (after B9) |

All migrations are additive and run on deploy. The hosted database must be backed up (Neon branch) before each deploy that migrates.

## 6. API and component contracts (proposed)

- `PUT /me/onboarding` — answers may include `skipped: [question_id]`. New keys `interface_language`, `activities[]`, `guidance` (`recommended`, `balanced`, `independent`). Implemented in Phase 1 with one change: Egyptian Arabic was added to the existing `learning_language` question (`egyptian_arabic`) instead of a separate `explanation_language` key, and a missing answer means automatic (see `LEARNING_STUDIO_PHASE1_HANDOVER.md`).
- `GET /me/personalization` → `{declared, inferred: [{signal, value, count}], automatic: bool, locks: [key]}`. `PUT` changes `automatic` and `locks`; `POST /me/personalization/reset` clears inferred signals.
- Teaching session gains `state` ∈ `initializing, explaining, demonstrating, exploring, awaiting_response, feedback, assessing, remediating, completed`. New actions: `checkpoint` (server issues an approved item through `practice/next`), `detour` `{accept|decline}`, `step` `{index}` to revisit a timeline step. Invalid transitions return 409.
- Canvas v3: `{version: 3, steps: [{elements: [...], reveal: bool}], annotations: [{target, text, evidence_ids}], lab?: {lab_id, params}}`. Elements: `text, shape, arrow, label, equation, table, code` plus all v2 primitives. Same validator rules: bounded sizes, cited evidence, text rendered as text, no execution.
- Lab module: `{id, schema(params), run(params) → frames, describe(frame) → accessible text}`, pure and deterministic.

## 7. UI component plan

Reuse `components/ui` and Notch tokens. New components in `features/student/portal/learning/`: `StudioShell` (collapsible panels, Focus Mode, keyboard shortcuts), `ConceptNavigator` (wraps the existing roadmap nav), `CanvasStage` (v1/v2/v3 dispatcher, step reveal, reduced-motion), `Whiteboard`, `LabFrame` and the two labs, `CheckpointCard` (wraps `PracticeCard`), `DetourBanner` (accept, decline, return), `SessionTimeline`, `PersonalizationInsights` (on `/student/st18`).

## 8. Implementation phases

Each phase is one branch and PR, with tests, a handover note and screenshots, merged only with owner approval.

| Phase | Scope | Depends on |
|---|---|---|
| 0 | Fix the question-generation retry plan order bug | — |
| 1 | Onboarding v2 and skip; preferences page update | B2, B3 |
| 2 | Studio shell: collapsible panels, Focus Mode, timeline UI | B8 |
| 3 | Teaching state machine, interrupt, scored checkpoints from the bank | Phase 0 |
| 4 | Canvas v3 whiteboard and step reveal | Phase 3 |
| 5 | Lab registry and two labs, instructor approval | B4, B5 |
| 6 | Detour into diagnosis from the session and return | B7 |
| 7 | Automatic personalization | B1, B9 |
| 8 | Analytics events, Arabic RTL, accessibility pass | B9 |

## 9. Acceptance criteria and testing

The brief's §20 journey becomes one API journey test (extending `test_student_journey.py`) and one browser run on the live site with approved model calls:

1. Skip onboarding → defaults applied; edit later → saved.
2. Home shows a recommendation with a reason; enter it.
3. Studio: collapse both panels, Focus Mode keeps the tutor reachable.
4. A canvas step reveals; a lab run gives the same frames for the same parameters (unit test).
5. Ask a contextual question → cited answer.
6. Checkpoint from the bank → one attempt, one mastery update; repeating the request creates none (idempotency test).
7. Repeated errors → detour offered → accept → episode → return to the same teaching step; decline keeps the session.
8. Resume next day at the same state.

Rules: no test is weakened; backend `pytest`, engine tests, frontend `typecheck` and `npm test` run per phase; model calls are announced first; live checks state what was and was not verified.
