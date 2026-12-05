# Backend implementation plan

> **Superseded in part (2026-11-30).** Decisions and contracts now live in [`docs/backend/`](backend/README.md) and tasks in [`docs/tasks/`](tasks/README.md). Notably: the database is shared with the reference schema (D12), the engine stays TypeScript behind a job table (D10), and the privacy model is ours (D9). Sections 1 and 5 below remain valid background.

Status: proposal, 2026-11-30. Based on a read of `youssefelshazly2005/notch` (`main` @ `750aaa2`) against this repo (`notch/instructor-courses` @ `1b3947d`).

## 1. What differs between the two repos

| | **This repo** (`Lioomr/adaptive-learning-platform`) | **Theirs** (`youssefelshazly2005/notch`, a.k.a. Tilwa) |
|---|---|---|
| Shape | Django skeleton (`/api/v1/health/` only) + frontend-only **Notch-Demo** (Next.js, Zustand, localStorage, 2 courses, fictional data) + exported Retool **KG engine** | Full-stack **Next.js 16 + TypeScript** app: API routes, server layer, migrations, tests, deployed on Vercel |
| Backend | Django 5.2, DRF, Postgres 16, Docker Compose (team-approved stack). No models, auth, or endpoints yet | `src/app/api/*` + `src/server/*`, plain SQL migrations (`001`–`010`), Neon/PGlite, `jose` sessions |
| Data model | Proposed only (`docs/database-schema.md`): learner pseudonym, consent, append-only `InteractionEvent`, `MasterySnapshot`, `RoutingDecision`. Not implemented | Implemented: tenants, users, memberships, course_access, advisor_assignments, records, audit_events, material_versions, evidence_chunks, embeddings, SIS schema, `km_*` graph tables, build jobs. Row-level security per tenant |
| Roles | student / instructor / advisor (+ demo), route-level only | student / instructor / advisor enforced server-side, tenant-scoped, advisor assignment checks |
| Mastery / adaptivity | Demo formula only: `round((6·prev + 4·score)/10)`; prerequisites < 70 only recommend review | Concept ordering by prerequisites, difficulty by performance, diagnostic, objective-level formative evidence |
| Knowledge graph | `kg-engine`: bundles → extract (2 passes) → normalize → link → validate → commit, confidence tiers, human review queue; needs a Retool adapter | Built into the app: Gemini extraction with citations, instructor approves each relation, cross-course prerequisites, 225 concepts / 259 edges published for CET351 |
| AI | None (demo says no AI engine) | Gemini server-side tutor, question bank drafts, OCR of slides, embeddings retrieval, token budgets, rate limits |
| Integrations | None | Replaceable SIS adapter (`demo_sis` schema), material ingestion, PDF/Markdown import |
| Tests/CI | Playwright for student/advisor frontend; one frontend CI workflow | 148 offline tests (vitest), Playwright, live-smoke and production-check scripts |
| Privacy | Consent + pseudonymous `learner_id`, no durations/answers in log (designed, not built) | Synthetic data, tenant isolation, audit events |
| Team | Notch-Demo portals: Menna (student), Omar (instructor), Mahmoud (advisor) + Linear | Mohamed Tarek, yshazly + Claude commits |

**Bottom line.** Their repo is a finished vertical slice on a different stack. Ours has the agreed stack, a ready frontend, and a stricter privacy/research design, but no backend code. They are not mergeable: two runtimes, two schemas, two auth models.

## 2. Decision to confirm today

**Keep Django/DRF/Postgres as the system of record. Borrow their design, not their code.** Reasons: it is the team-approved stack; our schema doc has research-grade requirements they lack (consent gating, pseudonymous `learner_id`, append-only events, no timing/answer text); the Django admin and auth help a graduation project. Use their repo as a reference implementation and as a test oracle.

Reuse from theirs, in order of value:
1. Tenant/role/course-access model and advisor-assignment checks (port to Django permissions).
2. Concept → prerequisite → evidence-citation model and the "model proposes, instructor approves" workflow.
3. Question-bank and diagnostic selection logic, tutor guardrails, token budget and rate-limit policy.
4. SIS adapter boundary (`integration_inbox`, `result_projections`).
5. Test cases from `tests/*.test.ts` as acceptance scenarios (re-expressed in pytest).

If the team prefers to adopt their stack instead, this plan collapses to "fork, rebrand, wire our frontend to their API"; the phases below still apply but P1 and P2 shrink. That is the one decision that changes everything, so settle it first.

## 3. Target architecture

```
Next.js frontend (Notch-Demo/frontend)  ──HTTPS/JSON──►  Django + DRF  /api/v1/
   Zustand store -> API client                             apps/accounts   auth, roles, consent
                                                           apps/courses    course, concept, prerequisite, enrollment
                                                           apps/content    items, resources, chunks, approvals
                                                           apps/learning   sessions, InteractionEvent (append-only)
                                                           apps/mastery    snapshots, routing decisions
                                                           apps/advisor    caseload, risk, notes
                                                           apps/kg         graph versions + review queue (wraps kg-engine)
                                                           apps/ai         tutor / question drafting behind a provider interface
                                       Postgres 16  ◄──────┘     + Celery/RQ worker for KG builds and AI jobs (Phase 4)
```

Rules: contract first (OpenAPI is the source of truth); every endpoint checks role and course scope server-side; the interaction log is append-only; no answer text, durations, names or emails in events; AI calls only from the server after permission checks.

## 4. Phases

| Phase | Outcome | Exit criteria |
|---|---|---|
| **P0 Foundations** (today) | Decision recorded, OpenAPI skeleton, repo conventions, CI for Django | `pytest` + `ruff` + `manage.py check` green in CI; `docs/openapi.yaml` draft merged |
| **P1 Identity & courses** | Custom user, roles, JWT or session auth, course/enrollment/instructor/advisor models, consent | Role matrix tests: each role sees only its scope; seed command loads the 2 demo courses, 10 students, 20 concepts |
| **P2 Learning loop** | Items, attempts, append-only events, mastery update, prerequisite review recommendation | Server reproduces the frontend formula exactly (golden tests from `services/mastery.ts`); idempotent submission by ID like the store |
| **P3 Instructor & advisor** | Course overview, concept analytics, question approval, advisor caseload and risk | Endpoints back every instructor/advisor screen in `SCREEN-MAP.md` |
| **P4 Knowledge graph & AI** | KG build as background job, review queue, graph read API; tutor and question drafting behind a provider interface with budgets | A bundle in → reviewed graph out; AI path has a fake provider in tests |
| **P5 Frontend cut-over** | Replace localStorage store with API client, feature-flagged | Playwright suites for student/advisor pass against the real API |
| **P6 Hardening** | Export (JSONL, pseudonymised), audit log, rate limits, Docker deploy | Privacy checklist from `database-schema.md` signed off |

## 5. Multi-agent work split

Principle: one owner per directory, contracts before code, small PRs into an integration branch, and a human merges.

| Agent | Role | Owns | Does not touch |
|---|---|---|---|
| **Claude** (lead/architect) | Reviews both repos, writes contracts, models, permissions, mastery logic, reviews every PR | `docs/`, `apps/accounts`, `apps/courses`, `apps/mastery`, `config/` | frontend, kg engine internals |
| **Codex** | High-volume implementation from contracts: serializers/viewsets, migrations, seed command, pytest suites, CI workflow | `apps/learning`, `apps/content`, `apps/advisor`, `tests/` | models owned by Claude without a request |
| **Antigravity** | Browser/UX side: frontend API client, store cut-over, Playwright against the live API, KG engine adapter off Retool | `Notch-Demo/frontend/services`, `frontend/tests`, `knowledge-graph-enginex`, `apps/kg` | Django auth and permission code |

Handoff protocol:
1. Claude merges the contract (OpenAPI + model sketch) first. Others start only after it lands.
2. Each agent works in its own git worktree on a branch `backend/<area>-<agent>`; PRs go to `integration/backend`, not `main`.
3. Every PR lists the contract section it implements and the tests that prove it. Claude reviews; a human merges.
4. Conflicts in shared files (`config/settings.py`, `config/urls.py`, `requirements.txt`) go through Claude only.
5. Linear issues map 1:1 to PRs, so the existing board keeps working.

## 6. Today's task list (day 1)

| # | Task | Owner | Done when |
|---|---|---|---|
| 1 | Confirm stack decision (section 2) with the team | You | Decision noted in this file |
| 2 | OpenAPI draft for auth, courses, concepts, items, attempts, mastery, advisor | Claude | `docs/openapi.yaml` merged |
| 3 | Django project hardening: settings split, env handling, DRF defaults, `ruff`, `pytest-django`, CI workflow | Codex | CI green on a PR |
| 4 | `accounts` + `courses` models, migrations, role permission classes, role matrix tests | Claude | tests green |
| 5 | Seed command from `Notch-Demo/frontend/data/fixtures.ts` (2 courses, 10 students, 20 concepts, questions) | Codex | `manage.py seed_demo` idempotent |
| 6 | Port `services/mastery.ts` to Python with golden test vectors extracted from the TS tests | Claude | parity tests green |
| 7 | KG engine adapter spike: replace `retoolDb` and `openai` globals with Postgres and a provider interface; document gaps | Antigravity | spike branch + gap list |
| 8 | Extract acceptance scenarios from their `tests/*.test.ts` (learning, sis, prerequisites) into a shared checklist | Antigravity | `docs/acceptance-scenarios.md` |

## 7. Risks and open decisions

- **Stack split** (section 2) is the main risk; undecided it blocks everything.
- **Auth**: session cookie vs. JWT. Recommendation: Django sessions + CSRF for the Next.js app on the same site; revisit if the frontend deploys on another origin.
- **Withdrawal rule** and retention are still unresolved in `database-schema.md`; do not start collecting real events until ethics/consent is approved.
- **Open schema questions** from that doc: vector store choice, whether instructors must approve generated questions (their repo says yes; recommend we follow it).
- **Retool dependency** in `kg-engine` is only an adapter job, but the engine is TypeScript, so either run it as a Node service or port the policy and validation steps to Python. Recommendation: Node service for now, behind `apps/kg`.
- Their `/.tilwa-private` workspace code and any keys must never be copied here.
