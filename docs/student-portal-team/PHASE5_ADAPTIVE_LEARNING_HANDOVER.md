# Phase 5: Adaptive Learning Handover (Checkpoint B)

## Status and scope

Phase 5 was implemented on `claude/student-portal-phase5`, from `main` at `f16efaf` (after Phase 4, PRs #41 and #42). It adds **durable diagnosis episodes** (diagnosis, remediation, reassessment, return to the original goal) to the existing lecture learning page, as APPROVED_DECISIONS §1 requires. It reuses the existing readiness, warnings, approved practice bank, grading and Knowledge Tracing. The operational tracer is unchanged; BKT stays the comparator.

One additive migration is included: `learning/0016_diagnosis_episode` creates `nb_diagnosis_episode`. The existing learner-erasure function already deletes this table's rows through its `to_regclass` guard; a test proves it. No existing table is altered. The migration has **not** been applied to any shared environment by this work.

## What was wrong before

Before Phase 5, readiness inferred a "confirmed gap" whenever **any** answer on the prerequisite followed a `diagnostic_started` warning event. That is exactly what the approved decisions and the Person 1 brief prohibit ("never interpret a generic later answer as an episode outcome"; "the current check … is not a durable diagnosis decision"). Readiness now reads **only episode outcomes**. The two learning-page tests that encoded the old inference were rewritten to go through episodes, and their final assertions are unchanged. One of them now also asserts that a generic answer outside an episode does **not** confirm a gap.

## Episode model and lifecycle

`DiagnosisEpisode` binds the learner, course, published release, original target objective, prerequisite objective, `depth` (1 or 2, the prerequisite's distance from the original target in the released graph) and an optional `parent` episode. It also records the trigger (`proactive` or `reactive`) and the policy version. Only the server-issued deliveries listed in `deliveries` (each tagged with its stage) can drive an outcome.

| Stage | How it ends |
|---|---|
| `diagnosing` | `evaluate` → `confirmed` (moves to `remediating`), `cleared` (closed), `inconclusive` (closed), or still collecting |
| `remediating` | explanation and practice of the prerequisite; never decides anything; `reassess` moves on |
| `reassessing` | `evaluate` → reassessment `cleared` (closed: return to the goal), `not_cleared` (back to `remediating`), `inconclusive` (closed), or still collecting |
| `closed` | also reached by `exit` (advisory override, `exit_reason=learner_exit`, outcome unchanged) or a release change (`exit_reason=release_changed`) |

Database constraints: depth 1 or 2; a known stage and outcome; `closed_at` set exactly when closed; a target never equal to its prerequisite; at most one open episode per learner, target and prerequisite.

### Endpoints (all student-only, own learner, active consent for writes)

- `GET /courses/{id}/learning/diagnosis?target_objective_id=` returns `{active, episodes}` for the current release. This is what lets a check resume after reload or interruption.
- `POST /courses/{id}/learning/diagnosis` with `{target_objective_id, prerequisite_objective_id, trigger?, parent_id?}` starts a check (201), or returns the open one for the same prerequisite (200).
- `POST /courses/{id}/learning/diagnosis/{episode}/practice` issues the next unseen approved item through the shared `deliver_practice` (the same rules as `practice/next`) and binds it to the current stage. Answers and hints use the existing `/attempts` and `/hints` endpoints.
- `POST …/evaluate`, `…/reassess` and `…/exit` take no body. A body is refused, so no client can submit an outcome.

## Outcome policy: provisional, configurable, no new cutoffs

`apps/learning/domain/diagnosis.py` (`DiagnosisPolicy`, version `d43-provisional-1`) decides a stage only through the **approved D43 levels** of the prerequisite (`warning_level`, `MIN_EVIDENCE`, `SIGNIFICANT_BELOW`, `MINOR_BELOW`). It decides only after at least one **independent** answer bound to that stage. An assisted (hinted) answer does not count, following the existing D22 assistance rule.

- significant → CONFIRMED; no warning or minor → CLEARED;
- low confidence, or no independent stage answer → keep collecting; once no unseen approved item remains → INCONCLUSIVE;
- **missing evidence never confirms**, and an exit never invents an outcome.

The deterministic examples are in `apps/learning/domain/tests/test_diagnosis.py`. They cover all three outcomes, assistance, exhaustion, reassessment, the two-level limit, cycles and the latest-outcome rule.

### Unresolved academic parameters (need approval before tightening)

These are also listed in `diagnosis.UNRESOLVED`:

1. The minimum number of episode-bound answers per stage beyond one independent answer.
2. The maximum number of items per stage. Today it is bounded only by the approved pool and D43 `MIN_EVIDENCE`.
3. Whether outcomes should weigh only episode-bound evidence instead of the operational estimate, which includes earlier history.
4. Tie-breaking between equally weak prerequisites. Today the existing weakest-first order is used.
5. How many reassessment rounds to offer before advising other support.

## Two-level limit, cycles and override

- A first-level check may target any prerequisite within the existing two-level walk. Its depth is that prerequisite's walk depth.
- A nested check (with `parent_id`) is allowed only from an open depth-1 episode, only for a **direct** prerequisite of the parent's prerequisite, and never for a concept already in the chain. Depth 3 is refused at three places: the API, the pure policy and a database constraint.
- `exit` is always available. Learning is never locked, and readiness keeps `can_proceed: true`.

## Frontend

- The "Review prerequisite" action now starts or resumes an episode. The previous temporary check box is replaced by `DiagnosisPanel` (`data-testid="prerequisite-check"`), which shows the server state and offers Answer questions, See the result (enabled only after an answer in the current stage), Check again, Leave the check, Return, and a second-level option.
- `PracticeCard` takes an `episodeId`. Its items then come from the episode, so they are bound, while grading and hints are unchanged.
- An open episode for the current goal is fetched with the readiness data and shown again after reload.
- The explanation (Phase 4) and the understanding check follow the prerequisite during a check and return to the original goal afterwards.

## Tests

| Suite | Result |
|---|---|
| Backend full suite | 1603 passed, 20 skipped (same skips as `main`) |
| New `apps/learning/tests/test_diagnosis.py` | binding and idempotent start, two-level and depth-3 refusal, confirm, remediate, reassess, clear and return, missing or assisted evidence → inconclusive, a generic answer never confirms, exit records no outcome, nesting and cycles, release change closes without an outcome, privacy between learners, a client cannot post an outcome, evaluation writes no mastery, erasure |
| New `apps/learning/domain/tests/test_diagnosis.py` | policy examples |
| Frontend typecheck, `npm test` | clean, 141 passed |
| Ruff and ESLint on changed files | clean |

## Browser verification

See `phase5-screenshots/`: `diagnosis-started.png`, `diagnosis-confirmed-remediation.png` and `diagnosis-left-mobile.png`. These were taken from a local build of this branch that read the published CET351 course from the hosted API as the demo student. **The new diagnosis endpoints are not deployed yet, so the browser answered them with sample episodes**, and every write was intercepted, so nothing reached the hosted service. The run confirmed the following: See the result is disabled before an answer; an open check is shown again after reload; the panel moves from diagnosing to remediating with a second-level option; and leaving after a confirmed gap says the gap is still open and offers to return.

## Not verified

- The flow against the real deployed endpoints and the hosted database. This needs the migration applied by the normal Railway deploy, which runs migrations on start, after the owner approves the merge.
- Arabic right-to-left layout of the panel. The strings are bilingual, but only English screenshots were taken.
- Reactive triggering from struggle (`trigger: "reactive"`) is accepted by the API, but the page always starts checks as proactive.
