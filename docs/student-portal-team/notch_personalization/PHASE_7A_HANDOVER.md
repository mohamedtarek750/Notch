# Person 2 handover for independent verification

## Scope and implementation

**Status:** fixture-development implementation complete. Phase 3B, Phase 5B and Phase 7B require shared integration approval. The three loopback interfaces use synthetic content, learners and academic outcomes. There is no live authorization for the CET351 activity.

This report consolidates the implemented state against the Person 2 specification and the shared [team contracts](../SHARED_CONTRACTS.md), [ownership map](../FILE_OWNERSHIP.md), and [database plan](../DATABASE_OWNERSHIP.md). The original local decision package remains the logical target. Earlier [lab setup and component contract](../../../Notch-Demo/frontend/dev/activity-lab/README.md), [design audit](../../../Notch-Demo/frontend/dev/activity-lab/design-audit.md), and [effectiveness design](../../../Notch-Demo/frontend/dev/activity-lab/effectiveness-design.md) provide implementation detail.

| Layer | Responsibility |
|---|---|
| Context and eligibility | `personalization.py` projects authorized learner, release, readiness and preferences through existing services. It checks objective alignment, sources, template support and approval. The development port supplies separate synthetic authority. |
| Ranking and sequence | `presentation_ranking.py` filters before ranking, applies available reliable inputs, and resolves stable ties. `learning_sequence.py` chooses an introduction, optional application and required Person 1 checkpoint, and preserves valid progress on meaningful changes. |
| Content and generation | `learning_content.py` separates immutable revisions from review. `content_generation.py` checks reuse, bounded adaptation and only then authorized synthetic generation. New configurations remain pending manual review. |
| Runtime and composition | `learning_blocks.py` defines compatible versions. `activity_runtime.py` validates actions and replayable fixture snapshots, computing exact recall. React uses the versioned renderer registry in the standalone workspace. |
| Evidence and preferences | `effectiveness.py` associates independent comparable outcomes and keeps engagement and subjective feedback separate. `preference_evolution.py` offers optional explicit decisions. `scripts/personalization_verification.py` exercises the connected fixture chain. |

## Approved decision traceability

| ID | Classification | Evidence and open boundary |
|---|---|---|
| P01 Dynamic sequence | Fully implemented for development | Deterministic ordered sequence and required checkpoint through the real planner. |
| P02 Hybrid constrained orchestration | Partially implemented | Deterministic planner and hard eligibility gates verified. Optional AI planner deferred. |
| P03 Meaningful adaptation | Fully implemented for development | Temporary request, context change, remediation return, difficulty and authorization replan in memory. Durable replay remains open. |
| P04 Hierarchical blocks | Fully implemented for development | Experience → registered blocks → developer-owned React renderers. |
| P05 Extensible activity families | Fixture-only | Recall, step-by-step and visual fixtures run. First live source and activity approval remain unresolved. |
| P06 Reuse, adapt, generate | Fixture-only | Eligible immutable reuse and bounded recall adaptation run before the deterministic fake. Real generation is deferred. |
| P07 Context-aware ranking | Fully implemented for development | Phase 2 score and stable ties consume projected eligible inputs. Thresholds and weights are uncalibrated. |
| P08 Separate effectiveness dimensions | Fixture-only | Academic outcomes, reliability, engagement and subjective feedback are distinct. Association is observational. |
| P09 Hierarchical profiles | Fully implemented for development | Reliable concept → course → explicitly relevant global fallback. Temporary choice stays session-scoped. |
| P10 Explicit preference confirmation | Fixture-only | Accept, reject and defer operate on fixture preference state. Person 3 owns live preference mutation. |
| P11 Independent approval | Fixture-only | Structural and academic checks plus manual fixture review. Instructor authorization and production policy pending. |
| P12 Versioned explanation reuse | Fixture-only | Approved exact revisions and fallback remain eligible while new alternatives await review. |
| P13 Feedback and academic evidence | Production integration pending | Deterministic instructional feedback and separate mock checkpoint. Replace mock outcomes with Person 1 authority. |
| P14 Snapshots and events | Production integration pending | Versioned process-local experience and activity snapshots, restore and revocation suppression. Durable state and approved event schema pending. |
| P15 Authorized vertical slice | Production integration pending | Connected development verification completed. A real published objective, rights-checked content and real checkpoint still require Phase 7B. |

The logical brief describes live content availability, logout resume, and possible hybrid AI planning. The implementation runs on isolated fixtures, restores while the development process survives, and uses deterministic planning. Learner reports need these boundaries. Additional activity families, AI planning and more advanced ranking are optional follow-ons. Approved rights checks, durable resume, checkpoint authority and privacy approval are mandatory for live integration.

## Person 1 contract

| Input or decision | Existing authority | Current fixture | Required handoff |
|---|---|---|---|
| Authorized objective | Session auth, enrollment, `load_course`, released graph and canonical D38 objective | `catalog` and synthetic objective refs | Pin canonical objective, active release and any original objective for every projection. Derive learner and course on the server. |
| Knowledge and readiness | `CourseGraph.state`, `assess`, readiness and next routes | Six synthetic profiles and mock context change | Send estimated mastery, independent evidence count/band, reasons and recommendation. Keep unassessed values unknown. |
| Evidence reliability | Existing evidence count/band and eligibility rules | Fixture sample counts and Phase 6 reliability heuristic | Agree data quality and comparison-group inputs. Keep Person 1 evidence strength, mastery estimate and Person 2 sample sufficiency distinct. |
| Prerequisite and remediation | Released prerequisite links plus readiness/next projections | Synthetic prerequisite objective and explicit mock clearance | Provide authorized episode, depth, original and current objective, eligible items and authoritative reassessment status. A durable episode and return view are unresolved. |
| Required checkpoint and completion | Existing `/practice/next`, `/attempts`, `/hints`; `nb_delivery` and validated answer event | `mock_checkpoint` through workspace | Bind delivery or approved requirement to experience, objective and release. Confirm readiness to continue from the server. A UI completion flag has instructional meaning. |
| Authoritative outcome | `AttemptView`, `attempts_for`, answer event and delivery revision | `AcademicOutcome`, generated only after mock checkpoint returns | Project stable event and delivery IDs, known correctness, learner/course/session/objective/release and trusted sequence/order. |
| Independence and family | Assistance at submission, delivery family, independent-family evidence rules | `Evidence` disposition and synthetic family | Confirm first independent family semantics, retries, unknowns, exam exclusion and assessment context. |
| Academic comparability | Delivery difficulty/context and approved bank revisions | Explicit synthetic comparison group | Define comparable strata across item revisions and objectives. Missing or incompatible strata supply no credit. |
| Return semantics | Person 1 routing and reassessment | Explicit mock clearance restores saved original plan | Authoritative return signal with current release and permission reference. Person 2 revalidates restored content. |

## Person 3 contract

| Item | Integration contract |
|---|---|
| Middle panel | `MiddlePanel` takes concept and objective labels, optional `ExperienceView`, `busy`, `error`, typed `onEvent`, and optional `checkpoint` slot. Use the workspace as a composition example. |
| Authoritative view | Objective/release, plan revision, ordered versioned block references, active reference, completion flags, optional activity state and displayed block, temporary choice, mode, and pending/notice status. Plan status covers ready, incomplete, complete and unavailable. Supply loading when no view has arrived and structured errors from the host. |
| Events and checkpoint | Activity action, mode, presentation request, review, continue, resume and regeneration return a new authorized view. Inject Person 1’s real delivery component through the checkpoint slot. Use session/CSRF and expected revision at mutation boundaries. |
| Snapshots | Activity snapshots bind template, revision, release and mode to replayable development actions. The experience snapshot binds private learner/session state, policy versions and remediation return context. Production needs opaque private handles, bounded history, current rights checks and a concurrency contract. |
| Preferences and source authorization | Existing `GET /me` and `PUT /me/preferences` own explicit preference updates. Temporary requests stay private to the experience. Person 3’s citation capability must check allowed metadata, excerpt, page and document facets independently of model rights. |
| Theme and responsive layout | Compose with existing student shell, buttons, cards, Notch tokens and mobile drawers. Harness CSS and mock roadmap/support are replaceable. Coordinate the explanation/tutor split and any imported renderer styles. |
| Public contract coordination | Review proposed released content and experience revisions, typed operation/status payloads, suggestion accept/reject/defer and resume reference before OpenAPI, routes, shared client, or navigation changes. |

## Instructor and Knowledge Model gates

Use the guarded current published application graph and exact canonical objective. Verify approved concept revision, current material version, approved evidence chunk and citation membership on that release. Check model processing and student display as independent rights. Keep staff file viewing permission separate from student citation capabilities.

The instructor-side owner must define who can approve an activity and record the reviewer, decision, revision, academic rationale and policy version. Concept extraction confidence and graph publication remain separate from activity approval. Review generated configurations manually until an activity-specific policy is approved. Release supersession or revoked source evidence blocks delivery and resume even when review history exists.

The proposed first live activity is CET351 `recall.calculate`, using the confusion-matrix template. Launch requires an actual released objective, exact approved course source and independent display/model rights, a reviewed template configuration with rationale, and a Person 1-approved checkpoint. The development source and counts confer no live authority.

## Consolidated deferred persistence and worker proposal

| Area | Reuse and proposed additive boundary |
|---|---|
| Identity and academic stores | Reuse `nb_learner`, `nb_consent_record`, `nb_preference`, `nb_learning_session`, `nb_delivery`, `nb_interaction_event`, the approved bank, released KM and unmanaged reference mappings. Person 1 retains authoritative mastery and routing. |
| Phase 3B academic content | Add managed tenant/course content identity and append-only immutable revision with exact release/template, bounded payload, policy and generation provenance. Link exact material version/evidence rows under guarded reference scope. Add append-only academic review and audit facts. Keep private learner IDs out of reusable content. |
| Phase 5B private state | Add experience and immutable plan revisions tied to the existing session, plus the private activity snapshot/instance. Persist active block, completed references, allowed temporary choice and authoritative remediation-return reference. Use current eligibility epochs and server revision checks. |
| Exposure and effectiveness | Existing `explanation_shown` includes objective, style, locale and regenerated flag, with learner/course/session envelope. It cannot bind exact release, content/experience revision, instance or checkpoint. Add only privacy-approved linkage. Derive on demand initially. Materialize versioned aggregates only when load warrants it, with invalidation on policy, erasure and source rights changes. |
| Preference suggestions | Accepted account preference uses the existing Person 3 mutation service. If persistence is approved, keep offer identity, policy and next eligible time minimal. Compare-and-set against the current saved preference. Prevent account-keyed suggestion provenance from reidentifying a delinked learner. |
| Jobs and worker authority | Reuse `nb_engine_job`, leases, retry, cancel and result validation. Scope submission idempotency to requester/tenant/course/kind and canonical payload fingerprint. The current uniqueness is in-flight only. Use an atomic consumption record or unique origin-job reference, with row lock, to create at most one revision. Worker gets a claim-scoped bounded evidence capability and result writes, with Django performing validation and revision writes. |
| Consent and revocation | Validate enrollment, tenant, consent version, exam restriction and exact rights at submission, each generation/embedding dispatch, consumption, delivery and resume. Extend the own-claim tutor guard by an approved separate kind-specific boundary. Discard stale results and invalidate dependants when release or rights change. Return generic unavailable outcomes without restricted text. |
| Retention and erasure | Preserve D14 withdrawal policies, D26 anti-reidentification and existing audit contract. Extend `nb_erase_learner` review for private experience, exposure and derived data. The 24-hour tutor job rule covers tutor jobs. Approve any new job retention and purge rules and keep reusable material independent of learner identity. |

Current branch heads are accounts `0006`, core `0001`, jobs `0003`, knowledge `0003`, learning `0014`, and staff `0003`. Person 3 coordinates migration ordering with Person 1 and the instructor-side owner. Recheck heads at integration. Add Phase 3B managed library first, then claim-scoped job contract and authorization, then Phase 5B private state and erasure, and finally any approved exposure linkage and Phase 7B integration. Exercise fresh and populated upgrades, non-superuser grants, tenant/learner isolation, lost-response replay and concurrent compare-and-set. Keep migrations additive and the pinned Tilwa migrations intact.

## Attribution limits and empirical validation

`development-effectiveness-v1` uses correct / eligible associated outcomes for a sample of at least 2. For nonempty samples its reliability weight is `min(1, n/4)`. This is a sample sufficiency heuristic. Four observations cannot establish generalizable educational effectiveness or quantify statistical confidence.

A single eligible exposure before its independent comparable checkpoint can contribute. A sequence with an explanation and simulation supplies two plausible exposures, so the outcome is ambiguous for both. This conservatively drops potentially useful evidence and can make ordinary multi-block histories appear sparse. Future options include versioned sequence-level estimates, or approved experimental designs that isolate presentation differences and control learner, objective, difficulty and assistance. Define the attribution window, repeated exposure rules, target population, minimum sample sizes, uncertainty method, outcome metric, and validation protocol before production.

## Activity contracts

| v1 block | Validated content | Instructional runtime |
|---|---|---|
| Explanation and worked example | Named immutable revision and bounded text sections | Advance reveals one section. Complete follows the final section. |
| Visual explanation | Named revision, bounded labels and edges, and a text alternative | Render the structured diagram and text alternative. Learner can complete the block. |
| Guided exercise | Named revision and bounded instructional text sections | Advance, completion and deterministic guidance use the same section runtime. |
| Recall simulation | Exactly `tp`, `fp`, `fn`, `tn`, each an integer from 0 to 1000 | Adjust counts, reset, optionally predict an exact fraction or undefined, and complete. Recall is `tp / (tp + fn)`, with no value when the denominator is zero. Challenge mode gates the answer display on prediction. |
| Practice checkpoint | Required reference to an approved Person 1 handoff | Fixture accepts an explicit synthetic outcome. Production completion is authoritative from Person 1. |

The runtime validates the current content reference and exact snapshot template version before replay. Academic configuration comes from the reviewed revision. The private state carries scoped actions, mode and completion. There are at most 100 replayable fixture actions. The client renders plain structured data and never grades practice.

## Verification and evidence

From repository root, run `.venv/Scripts/python.exe -m scripts.activity_lab --port 3070`. Open [Activity Lab](http://127.0.0.1:3070/), [workspace](http://127.0.0.1:3070/workspace), and [Effectiveness Lab](http://127.0.0.1:3070/effectiveness). In the Effectiveness Lab select **Connected checkpoint verification** for the conflicting-preference profile.

The connected adapter drives the same workspace, content lookup, planner and activity runtime used by the lab. It completes an explanation and simulation, verifies exact adjusted recall `7/11`, and consumes the mock correct checkpoint. The trace has two plausible exposures and is excluded from per-format scoring. Eight further actual fixture workspace runs with the optional application stage unavailable supply four independent incorrect concise and four independent correct example outcomes. The existing estimator and Phase 2 ranker place the worked example first in a subsequent plan while keeping the required checkpoint. A suggestion appears while the saved preference is still concise. Defer and reject preserve it and the observations. Accept changes only the fixture preference.

| Acceptance coverage | Verification surface |
|---|---|
| Six profiles, temporary choice, pending reuse/fallback, mock remediation and return, interrupted refresh, required checkpoint, correct/incorrect/assisted, release revocation, obsolete or invalid resume | Existing workspace Chromium and workspace backend tests |
| Configuration bounds, exact and undefined recall, keyboard focus, progressive reveal, unavailable or obsolete activity | Existing Activity Lab Chromium and runtime tests |
| Cold/sparse history, ambiguity, incomparable outcomes, duplicate deliveries, source revocation, scope fallback, preference decisions | Existing effectiveness and updated Effectiveness Lab Chromium checks |
| Complete interactive fixture → checkpoint → association → derived signal → subsequent plan → explicit preference decision | `test_person2_vertical_slice.py` and Effectiveness Lab Chromium connected scenario |
| Worker isolation and no real academic writes | Backend isolated PostgreSQL regression, restricted fake worker suite, and connected test invariants |

Set `NOTCH_ACTIVITY_LAB_PORT=3070` and `NOTCH_HANDOVER=1` and run the three `*browser.mjs` scripts under the development lab. Workspace and connected Effectiveness screenshots go to the ignored `.venv/handover-evidence/` folder. Run the Python test selection as documented in the team setup with Phase 2–7A learning tests included, plus `npm run typecheck`, `npm test`, `npm --prefix engine test`, and the frontend build in the supported environment. Record platform build failures separately from the fixture acceptance tests.

Phase 7A results: **374** backend tests passed on fresh isolated PostgreSQL 18, including restricted worker integration with the deterministic fake provider. The connected test passed independently. **88** frontend tests and **15** worker tests passed. Frontend typecheck, targeted ESLint, Ruff and all three Chromium suites passed. The configured Windows Turbopack production build reproduced the known React and React DOM drive-letter alias failure. Linux/container production verification remains open.

## Changed-file inventory and publication

The seven development commits preceding Phase 7A are `c2fa8bf` (eligibility), `8daece7` (ranking and sequence), `a59f241` (versioned fixture content), `43bc6e4` (activity runtime), `826f71c` (workspace), `a997e7c` (Notch design), and `6fa0879` (effectiveness).

The fetched remote integration, Person 1, Person 2, and Person 3 refs were all at `25eeb7a` during the audit. The two peer refs contained no changed paths against the remote integration branch. This identifies the remote state only. The shared learning routes, serializers, migrations, student composition, job contracts and approval capabilities remain potential integration boundaries for unpublished or later work.

- Phase 1–3A domain: context/eligibility, versioned block registry, ranking, sequencing, immutable content, fixture generation and focused tests.
- Phase 4–5A.1 runtime and workspace: `apps/learning/activity_runtime.py`, `scripts/activity_lab.py`, `scripts/personalized_workspace.py`, development React renderers and workspace, setup and design audit in `Notch-Demo/frontend/dev/activity-lab/`, and focused tests.
- Phase 6: `apps/learning/effectiveness.py`, `apps/learning/preference_evolution.py`, fixture and mock outcome adapters, Effectiveness Lab, production proposal, and tests.
- Phase 7A: connected fixture adapter and test, development harness and effectiveness scenario wiring, Chromium handover capture, and this consolidated report. Run `git diff --name-status origin/integration/student-portal...HEAD` for the exact branch inventory after fetching.

Review in this order: Person 1 outcome and checkpoint contract, instructor academic and rights approvals, Person 3 public contract and migration sequence, then Phase 3B/5B persistence and Phase 7B joint acceptance. Optional additions can follow the first real authorized activity.

Recommended publication command after explicit approval: `git push -u origin feature/student-personalization`.
