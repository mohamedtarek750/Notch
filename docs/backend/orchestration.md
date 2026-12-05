# Orchestration rules

Roles: **CEO** (product owner + lead architect) owns contracts and decisions. **Manager** (one agent in Herdr) plans, assigns, monitors, integrates. **Workers** execute one task each. **QA** reviews and verifies.

## Gates (the manager stops and waits for the CEO)

1. **Any contract change**: `docs/backend/*`, `openapi.yaml`, data model, permissions, engine payloads, decisions. Workers request them in their report; the manager forwards the request with the exact lines and a recommendation.
2. **Each phase finish**: the manager sends a phase report (below). The CEO verifies it against the contracts. The next phase starts only after approval.

Everything else (task assignment, model choice, retries, parallel scheduling) the manager decides and logs.

Baseline kept regardless of the above (from `AGENTS.md` section 4): no secrets in output, no push to `main`, no writes to Neon without relayed CEO approval, no new dependencies without instruction.

## Difficulty tiers and model choice

The manager writes a tier into every task prompt.

| Tier | Work | Default agent/model | Escalate when |
|---|---|---|---|
| **H** (hard) | Domain ports with golden vectors, permissions, migrations, anything touching the shared schema or privacy rules, engine/job boundary | `codex` high effort (Claude only within the provider-balance limit below) | Never downgrade; if it fails twice, report to the CEO |
| **M** (medium) | CRUD endpoints, serializers, management commands, service layer, frontend API client | `codex` medium, or `agy` | One failed attempt → retry on H with the failure log |
| **L** (light) | Docs, fixtures, formatting, config tweaks, test scaffolding | `agy` | Any contract doubt → stop, report |

The actual agent kinds come from `herdr agent` on the CEO's machine; the manager maps tiers to them once, records the mapping in its first report, and keeps it stable unless the CEO changes it.

Task tiers: T-01 M (schema loader inside is H), T-02 H, T-03 H, T-04 M, T-05 H, T-06 H, T-07 H, T-08 M, T-09 M, T-10 H (review role, independent of the author's model).

## Provider balance (usage limits)

Claude usage is the scarcest limit. Rules, in force from P1 onward:
1. Claude is used for the **manager** and at most **one concurrent worker**. Never two Claude workers at once.
2. QA reviewers are `codex` or `agy` instances (read-only, fresh, never the author's own instance), not Claude.
3. Default agent per task is the **Agent column of `docs/tasks/README.md`**. Departing from it needs a one-line reason in the manager's report. Without a reason, tier H goes to `codex` (high effort), tier M to `codex` or `agy`, tier L to `agy`.
4. `agy` (Antigravity) must be used: engine (T-07), frontend (T-09) and all L tasks. Its first task is a Tier-L task, to calibrate output quality before M/H work is given to it.
5. If a worker's provider hits a usage limit, the manager reassigns to the next provider instead of waiting, and says so in the report.
6. The manager reports the count of running workers per provider in every status message.

## Model policy for P2 and later H-heavy phases (rotation)

P2 (accounts, permissions, consent) is privacy- and security-critical, so use the **strongest model and a high effort setting for every author and every reviewer**; no flash, hydrogen or low-effort models in P2.

Model pool (verify each name before use; select with the native flag through `herdr agent start ... -- <args>`):
- `codex`: `-m gpt-6.1-sol`, `-m gpt-6.1-terra` (terra is the machine default), with `-c model_reasoning_effort="high"`. `gpt-6.1-sol` is the CEO's name; if the CLI rejects it, report the exact error.
- `agy`: list with `agy models`; prefer `gemini-4-neon-xhigh`, `gemini-4-neon-high`, `gemini-4-carbon-high`, `gemini-4-argon-high`; `--effort high` or higher.
- `claude`: `--model opus` or `sonnet`, `--effort high`. Counts against the Claude limit: only the manager plus at most one worker.

Rotation rules:
1. The author and the reviewer of a task differ in **provider and model**.
2. The same model never authors two consecutive tasks, and never reviews work it authored earlier in the same phase.
3. Spread tasks across the pool so every available strong model is used at least once per phase; record the model next to each task in `docs/tasks/STATUS.md`.
4. A model that fails (rate limit, rejection, poor output twice) is skipped for the rest of the phase and the next model takes over; say so in the report.
5. Never invent a model name. Unknown name: ask the CEO.

## Parallelism rules

1. Start tasks only when their dependencies in `docs/tasks/README.md` are merged.
2. Two running tasks never own the same path. The manager checks the "Owns" column before launching.
3. Each worker has its own git worktree and its own database (`notch_<task>`).
4. Shared files are edited only by the manager, sequentially.
5. QA never reviews its own author's work with the same agent instance.

## Manager loop

1. Pick ready tasks → write the worker prompt (task file + tier + path ownership + report format + "read AGENTS.md").
2. Launch the worker in a Herdr pane, wait for `idle/done`, read the report.
3. Verify independently: run the stated test command in the worker's worktree; check changed paths against ownership; check the report's contract questions.
4. Send to QA; on pass, merge the PR into `integration/backend`; update `docs/tasks/STATUS.md`.
5. At phase end, send the phase report to the CEO and stop.

## Phase report (manager → CEO)

```
PHASE: P-x
TASKS: T-xx status each (merged | blocked | partial)
TESTS: full-suite command and result on integration/backend
CONTRACT CHECK: per contract file, any divergence found (or "none")
CONTRACT CHANGE REQUESTS: exact lines + recommendation
MODEL USE: tier → agent actually used, retries
RISKS / NOT VERIFIED:
NEXT PHASE: proposed tasks and parallel plan
```

## Phases

| Phase | Tasks | Exit |
|---|---|---|
| P0 | contracts complete (CEO) | OpenAPI bodies, event schema, engine payloads, conventions |
| P1 | T-01, T-05 (parallel) → T-02 | Schema loads on Postgres 18, golden vectors green |
| P2 | T-03, T-04 (parallel) | Auth + role matrix + catalog |
| P3 | T-06, T-07 (parallel) | Learning API, engine round trip with fake provider |
| P4 | T-08, T-09 (parallel), then T-10 | Instructor/advisor, frontend live mode, QA report |
