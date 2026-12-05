# P0 — Concept approval implementation readiness

**Owner decision date:** 2026-12-04

**Verified source baseline:** `2edb1a8be700efb2bc520716ab9f238db0458c8e`

**Status:** P0-1 through P0-5 are approved for implementation. P0-5 selects independent durable background graph publication and eligible question-bank approval (Option C). The baseline findings below describe the pre-implementation source. See section 9 for the final authorization refinement and verification results.

## 1. Baseline and gaps

| Area | Implemented in baseline source | Gap against approved policy |
|---|---|---|
| Threshold and review | `apps/staff/models.py:CourseSetting` and `apps/staff/migrations/0003_auto_approval_threshold.py` store the course threshold with default 80. `apps/knowledge/confidence.py:concept_state, publication_candidates` use the current threshold. `save_threshold` can immediately publish after a reduction. `apps/knowledge/services.py:publish_release` includes already published material in subsequent releases, subject to existing evidence rules. | P0-1 needs a recorded threshold and persistent disposition per revision. It must remove the threshold reduction as a release trigger for previously evaluated revisions. An increase must leave existing releases alone. |
| Scoring and failure | The trigger in `apps/knowledge/migrations/0001_concept_evaluation.py` queues a proposal with extracted concepts. `engine/src/worker.ts:runReady` drains builds then confidence work. `engine/src/confidence.ts:scoreConcepts, evaluate, runConfidenceEvaluations` batches cited excerpts, validates integer scores, stores result/error JSON and marks interrupted jobs failed. | P0-2 needs bounded retry, durable attempt records, and justified override when failures persist. Today `apps/knowledge/confidence.py:decide` returns 409 on approval without a valid score. A partial batch can persist successful scores alongside failures. Retry must avoid resetting or double-classifying the successful concepts. |
| Publication and visibility | `apps/knowledge/services.py:publish_release` selects additions, checks evidence and cycles, writes through `apps/reference/records.py:create_graph_release` and updates `published_ids`. `apps/learning/api.py:GraphView, PathView` and `apps/learning/learning_page.py:load_course, StructureView` select published releases. `apps/staff/bank.py:local_concepts` selects released concepts for concept-based bank generation. | Use the recorded decision at every publication entry point. Link the decision for each newly released revision to the actual graph release in the same transaction. Preserve the previous release on a failed publication. |
| Tutor | `apps/learning/api.py:TutorView` checks course role, consent and protected exams, validates optional objective and enqueues `tutor_answer`. `engine/src/handlers.ts:tutorAnswer` guards the request, fetches the released graph and retrieves authorized evidence. `reference/tilwa/src/server/ai.ts:retrieveEvidence` filters evidence status, publication and rights independently of graph membership. | P0-3 needs an explicit server-side purpose and release binding. The current objective check also accepts catalog objectives, and `apps/learning/learning_page.py:shown_job_locale, ExplanationView` can accept a completed job without proving official purpose or matching the stored job objective. |
| Audit | `apps/knowledge/models.py:ConceptEvaluation` stores mutable results, decisions and published IDs per proposal. `apps/accounts/{models,services}.py:AuditEvent, audit` record restricted actor/action/entity metadata. Release data has time, publisher and proposal IDs. `engine/src/confidence.ts:evaluate` writes model traces around batch calls. | P0-4 needs append-only per-revision attempts and approval records, plus explicit release links. Course-level events and a release publisher cannot identify who approved each concept in a mixed release. Existing traces alone cannot establish the complete requested history. |

Read with `docs/backend/{decisions,data-model,permissions,engine-jobs,engine-payloads,event-schema}.md` and `docs/backend/openapi.yaml`. The earlier D35/D36 material approval and D37 bank approval questions remain independent. `engine/src/handlers.ts:autoPublishVersion` marks evidence/material eligible. It has no authority over concept approval.

## 2. Database impact and reuse

Use the shared, layered PostgreSQL database under D12. The Instructor Portal manages proposal revisions, review decisions and threshold policy. The Student Portal reads the same course's released graph, objectives and assessment records through existing services. Approval metadata adds provenance to existing identities.

| Existing storage and ownership | Proposed extension or reuse |
|---|---|
| `nb_course_setting`, Django-owned | Keep `auto_approval_threshold` and existing course key. Snapshot the applicable value at the first successful classification of each revision, under ordering shared with threshold updates. A published revision or assigned review keeps its original disposition. |
| `records`, `knowledge_proposal` and `graph_release`; `apps/reference/{models,records,schemas}.py`; `reference/tilwa/migrations/001_core.sql` and `008_knowledge_graph.sql` | Use the existing immutable extraction payload as the revision anchor, keyed by tenant, course, proposal and concept ID. Continue publishing to existing release records and retain the `km_release` trigger and derived identities, memberships, citations and edges. Keep the existing graph and question identifiers. |
| `nb_concept_evaluation` and its insert trigger | Keep as scoring queue and status projection. Extend with retry eligibility, attempt counter and lease or fencing metadata as needed. Use a per-revision persisted disposition for approval selection. Keep JSON summaries as compatibility projections during rollout. |
| No full revision history today | Add Django-owned append-only attempt, decision and release-association records or equivalent durable structures. Key by existing revision tuple and unique attempt/operation ID. Attempt records include provider, model identifier and version, rubric version, evidence IDs, start/end or outcome timestamps, nullable integer score, outcome code and next eligible retry time. Record the applied threshold on the classification decision and link it to the attempt. Separate attempt outcome from model invocation so interrupted work can be recorded without rewriting it. |
| `nb_audit_event`, `model_traces`, `nb_engine_job` | Reuse generic audit events as activity summaries. Durable decisions carry the approval kind, authenticated reviewer where applicable, bounded override justification, timestamp, associated evaluation and later release link. Use sanitized operational diagnostics and the existing tutor purge path in `apps/jobs/service.py:purge_expired`. Keep learner questions, source excerpts and raw model responses out of academic approval history. |
| Existing courses, learner state, objectives, question bank and delivery tables | Continue using existing IDs and data contracts for graph, learning structure, mastery, readiness and questions. No separate Student Portal knowledge database or duplicate concept, course, learner or question identities. Mastery algorithms remain outside the change. |

**Consistency and permissions.** Extend the tenant RLS and role-grant pattern in `apps/knowledge/migrations/0001_concept_evaluation.py`, `db/sql/engine-role.sql` and `apps/jobs/migrations/0002_trigger_and_engine_grants.py`. Worker credentials can write scoring facts and rescore queue state within scope. Course authorization and Django publication services govern reviewer decisions and releases. Enforce append-only history with DB privileges/guards as well as application logic. Use idempotency keys, fenced claims, short transactions for threshold/decision ordering, and the existing graph locks in `apps/knowledge/{auto,confidence}.py` and release lock in `apps/reference/records.py`. Keep model calls outside DB locks. Verify concurrency and tenant isolation on PostgreSQL 18.

## 3. Affected contracts and components

| Surface | Proposed change |
|---|---|
| `apps/knowledge/{urls,views,confidence}.py`, `docs/backend/openapi.yaml` confidence GET/PATCH and decision POST | Keep course threshold separate from revision-applied threshold in responses. Add review reason, scoring/retry status, outcome and authorized history access. Keep ordinary approval distinct from override and explicit reconsideration. Validate justification, capability and terminal failure server-side, with repeat-request idempotency and stale-state conflict handling. |
| `apps/knowledge/{services,auto}.py`, `apps/reference/records.py` | Route manual and automatic publication through one persisted decision selector. Keep evidence and graph validity checks. Preserve graph shape and release IDs. Fence off legacy selectors during cutover. |
| `engine/src/{confidence,worker,model,handlers,schemas}.ts`, `engine/schemas/tutor_answer.{payload,result}.json`, `apps/jobs/schema.py` | Version scoring rubric and capture provider/model version when available, using an explicit unknown value when unavailable. Extend worker attempts and retry outcomes. Add explicit tutor purpose and official target/release binding to the job contracts and validate before model invocation. Add fields to both Django and engine validators. |
| `apps/learning/{serializers,api,learning_page}.py` and OpenAPI tutor, polling and explanation routes | Proposed existing route extension with explicit document vs official mode. Document mode carries no privileged objective binding. Official mode resolves a target in the authorized released graph and restricts teaching evidence to the authorized target scope. The worker rechecks release eligibility, material rights and protected exams before calling the model. Explanation tracking requires a completed owned **official** job with matching target and source eligibility under the agreed release-staleness policy. Preserve citation/abstention, consent checks and job ownership. Keep existing response transports compatible while the separate D40 drift is assessed. |
| `Notch-Demo/frontend/services/{api-client,api-types}.ts`; `features/instructor/semester/{live-confidence,live-extraction,live-lecture-detail,live-semester}.tsx` | Reuse existing controls for the course threshold, revision status, manual decisions and lecture evidence. Show that edits apply to future evaluations. Surface retries, terminal failures, rationale input and authorized history in the existing screens. |
| `Notch-Demo/frontend/features/student/portal/chatbot.tsx`, `features/student/portal/learning/explanation.tsx` | Bind the existing chatbot to document assistance and the existing concept explanation action to official teaching, pending compatibility confirmation. Keep the current screen structure. General jobs cannot be used as an explanation or evidence input to the official learning flow. |

**Server-side tutor boundary.** Document assistance may discuss what published source material says. Its result is an answer with citations and abstention, with no authority to introduce a concept ID, award mastery, mark prerequisites, record official explanation events or create assessed practice. Official teaching establishes the release/target binding independently of model output. Validate evidence references against the allowed release-linked and currently authorized source scope. Maintain independent server guards for graph, practices and prerequisite routes, including legacy approved items. Do not infer release membership from a client-supplied objective or a model claim.

## 4. Proposed rollout and migration strategy

1. **Approve implementation details and prepare a representative test database.** Inventory existing published, waiting, rejected, unscored and interrupted proposals, plus mixed-version workers and queued tutor jobs. Confirm role grants, snapshot/restore procedures and an explicit cutover policy for legacy pending revisions. Use representative fixtures without real student data.
2. **Expand schema additively.** Introduce queue metadata and durable history with indexes scoped by the existing tenant/course/revision identity. Apply schema and role grants before deploying writers. Keep reference migrations and current releases intact. Verify migration forwards on empty and representative populated databases, including idempotent data work and RLS.
3. **Deploy compatible writers and backfill observed facts.** Capture new attempts and decisions. Backfill only stored score/error, decision state and release associations that can be substantiated. Mark provenance as legacy and unknown fields explicitly. A proposal-level release reference alone is insufficient to prove when an individual revision first appeared. Never assign the current threshold to old events as historical evidence. Preserve existing releases and known rejections. Proposed conservative treatment for unresolved legacy waiting revisions is an explicit review or newly queued evaluation under the agreed cutover policy.
4. **Switch the release gate and tutor contract through a coordinated deployment.** Compare old/new eligible sets before enabling publication through persisted decisions. Block old publishers from bypassing the gate. During mixed versions clear or route queued tutor jobs safely under a compatible protocol. Proposed legacy default is document-only for requests without a purpose, with no official explanation side effects. Confirm whether existing old explanation clients require atomic rollout instead. Keep old reads and IDs compatible. Test duplicate invocations and interruption between attempt, decision and publication.
5. **Verify and retain an operational rollback.** Validate both portals and audit history on PostgreSQL 18. Prefer rolling back a compatible application version with history tables retained. A version that resumes current-threshold authorization is unsafe after cutover. Pause publication/rescoring if needed while continuing to serve the last release. A rollback that deletes history or rolls back released data requires separate authorization.

## 5. P0-5 — independent background publication (Option C)

`apps/knowledge/auto.py:finalize_course` runs graph publication and checked-bank draft approval. Calls in `apps/learning/api.py` at lines 89, 226, 380, 491 and 560 and `apps/learning/learning_page.py:load_course` can run this work as part of student flows. Instructor proposal, build history and confidence reads also have side effects. Removing a shared call wholesale can delay or suppress question availability as well as graph freshness.

**Approved scope.** Schedule Django-owned publication after an eligible scoring or manual-decision commit, using a durable queue/outbox and periodic reconciliation. Deduplicate per course/revision, reuse authoritative checks and locks, and continue serving the last release during failures. Define publication lag, visible status and recovery behavior. Inventory graph and bank calls separately. Moving bank approval or instructor read side effects requires explicit scope. Acceptance requires DB-level proof that scoped student GETs do not write graph or bank records and that new eligible releases appear without any student request. P0-1 through P0-4 can be implemented with the current triggers intact, apart from disabling threshold-change reclassification.

## 6. Acceptance-test matrix

| ID | Scenario | Required result | Suggested coverage |
|---|---|---|---|
| P0-1a | Evaluate scores 79, 80 and 81 against 80 | 79 stays in review. 80 and 81 can auto-publish after evidence/graph checks. Applied threshold is 80 for each. | `apps/knowledge/tests/test_auto.py` graph and confidence integrations |
| P0-1b | Lower threshold while a concept awaits review, then evaluate a new revision | Old revision stays assigned to review. New evaluation uses the new threshold. No new graph or incident edge for the waiting revision. | Same suite, with student graph/structure assertions |
| P0-1c | Raise the threshold after release. Race threshold update with successful scoring. Attempt reconsideration. | Earlier release survives. Race produces one documented ordering and one classification. Only authorized reconsideration appends a distinct event. | Real DB transactions, lock/idempotency cases |
| P0-2a | Fail once then succeed, then separately exhaust retries with stale lease and duplicate workers | Bounded retries are timestamped. Success classifies once. Exhaustion leaves null score and a human-reviewable failure. Stale writes cannot duplicate or overwrite results. | `engine/test/confidence.test.ts`, `apps/jobs/tests/test_engine_role.py`, DB worker integration |
| P0-2b | Review terminal failed revision with no reason, wrong role or another course. Then override it with a reason. | Invalid or unauthorized requests fail. Authorized override approve/reject is distinguishable from ordinary review, scores stay null, release checks still apply. | Knowledge integration and instructor frontend contract |
| P0-3a | Document request about a topic on a published page whose graph concept is pending. Replay the job as an official explanation. | Cited document assistance can answer within its scope. Forged explanation fails. No graph, mastery, diagnosis or assessed practice gains that topic. | `apps/learning/tests/test_learning_page.py`, `apps/learning/tests/test_api.py`, `apps/jobs/tests/test_engine_kinds.py` |
| P0-3b | Official target released, then try pending, foreign or stale targets, rights removal and protected exams | Current authorized target can receive cited teaching. Invalid target/evidence abstains or fails before generation. Course, rights, consent, and protected exam controls hold in both modes. | Worker stub and API/DB integration, `Notch-Demo/frontend/tests/api-client.test.ts` |
| P0-4a | Fail then retry, auto-approve another revision, record normal decision and override, publish mixed release | History records attempt identity, provider/model and rubric, evidence references, nullable scores, threshold, failure/retry timestamps, decision type, actor, reason and per-revision release association. No learner text or raw outputs. | DB audit integration and role/RLS insert-only tests |
| P0-4b | Replay a decision, fail a release transaction, attempt history mutation and rerun a legacy backfill | Replay is idempotent. No orphan release association. Runtime roles cannot overwrite history. Backfill keeps unknown provenance explicit and preserves releases. | Migration/transaction/grant tests |
| P0-5 | Perform student reads before and after the proposed scheduler cutover | After approved cutover, reads never publish. Background processing makes approved releases visible and the bank remains available. | PostgreSQL read/write instrumentation and browser smoke |

Existing coverage at `apps/knowledge/tests/test_auto.py:250,330,370` and `engine/test/confidence.test.ts` verifies important baseline cases when run. The threshold-reduction expectation in the baseline test describes existing behavior and will need a deliberate policy-driven update, with explicit coverage of persistent review and future evaluations. This documentation phase did not execute application tests or migrations. Earlier runs establish baseline evidence only.

## 7. Decisions needed before implementation

| Topic | Decision or risk |
|---|---|
| Retry budget | Confirm retryable error classes, max attempts, backoff, stale leases, and whether missing/withdrawn evidence requires re-extraction instead of another provider attempt. |
| Authorization | Confirm whether override and reconsideration require current course `can_review`, `can_publish`, or a stronger authorized capability and who may read rationale/history. Baseline ordinary approve under `can_review` can cause a release. |
| Evidence and release changes | Confirm target scope for official explanations, handling of release drift while jobs are queued or being polled, and whether an override can proceed if source evidence is unavailable. Keep rights and citation checks authoritative. Separate material release policy remains open. |
| Legacy revisions | Choose treatment of waiting and unscored revisions with unknown historical thresholds. Establish how to retain reviewer references and historical evidence IDs as accounts or materials change. |
| Retention and detail | Confirm durable history access and retention, justification limits and reviewer identity lifecycle. Provider model version may be unavailable, and precise legacy history cannot be reconstructed from mutable projections. |
| Publication schedule | Graph and bank effects must both leave student reads. Instructor read behavior must be inventoried separately, without expansion. |

**Readiness verdict:** The policy is fixed and the baseline has reusable release, scoring, authorization and review entry points. Implementation can be scoped after the open technical choices above are resolved, with full PostgreSQL and mixed-version verification before any live cutover.

## 8. Implementation status in the P0 working tree

| Decision | Implemented in source | Remaining verification or decision |
|---|---|---|
| P0-1 | `0002_concept_review_history.py` snapshots the threshold and classification on a valid result write, serialized with the threshold setter. Publication uses those snapshots or an explicit recorded decision. Legacy scores with no snapshot require review, and existing releases/rejections stay in place. | Verify the PostgreSQL ordering and legacy fixtures. Explicit reconsideration has no public operation. A legacy score is never assigned a guessed historical threshold. |
| P0-2 | The engine retries up to three times with exponential delay, skips previously successful scores, and fences result writes by attempt number. Stale processing is recoverable. Terminal failed-score reviews require a bounded justification under the existing course-review capability. | Execute worker and permission integration cases, including partially failed runs. Existing legacy rows without recorded attempts do not qualify automatically for override. |
| P0-3 | Requests declare document or official intent. Official jobs bind a released concept and accept only current, authorized published evidence cited by that concept. Document jobs cannot record official explanation events. Result polling and consumption revalidate consent, exam restrictions, release and citation eligibility. | The worker checks membership, exams and material scope, while consent is checked by Django on submission and delivery/consumption. A separate worker-side live consent lookup for queued jobs needs a narrowly scoped, approved access mechanism. Verify stale release and rights scenarios on PostgreSQL. |
| P0-4 | `nb_concept_history` records scoring outcomes, persisted approval/override decisions and release associations. RLS scopes the history, and a DB trigger rejects update and delete. Provider version remains null when unavailable. The instructor overview exposes up to ten recent event summaries per concept. | Verify role enforcement, retry/failure provenance, immutable writes, mixed releases and populated upgrades. Legacy history is not reconstructed. The queue is proposal-scoped and interrupted attempts are recorded when recovered. |
| P0-5 | `nb_publication_work` separates graph and bank state. Evaluation/decision writes schedule graph work transactionally. Completed draft jobs are durable inputs discovered by the bank reconciliation pass. Separate Django graph and bank processes lease work, fences state updates, uses bounded retry bursts and periodically reconciles. Student handlers read released content and still perform legitimate learning writes. Existing instructor proposal/build and bank paths can still finalize work. | Verify duplicate workers, publication recovery and meaningfully independent execution against PostgreSQL. Verify no graph/bank writes on student reads with a real database and verify release-dependent draft eligibility in both portals. |

The Django service reuses the existing shared database, graph release writer, advisory locks, question draft checks and audit event helpers. Model work remains in the TypeScript engine. Material publication and mastery logic remain outside P0.

### Rollout and rollback

- Keep the baseline running until isolated PostgreSQL verification passes on empty and representative populated data. Verify role grants and RLS, review the source of legacy pending proposals, and confirm the worker consent authorization decision with the owner.
- In an authorized maintenance rollout, stop old engine, publication and Django writers before schema cutover. Apply knowledge migrations 0002 and 0003 with the approved database role. Deploy compatible Django, engine and frontend versions together. Verify `run_publication --once` in the approved environment, then start the Compose `graph-publication` and `bank-publication` services. Confirm graph and bank progress without student requests. Review queued legacy tutor requests as document-only and preserve existing releases.
- If a failure affects publication, stop the affected publication service and any other affected writers, then continue serving the last valid release through a compatible read path. Preserve the additive schema and academic history during application rollback. Re-enable writers only after their release-selection and tutor-binding behavior has been checked. Running an older writer against the new approval state can bypass the new policy.

### Verification evidence and release gate

- Python domain and schema tests: **62 passed**. Django system check passed.
- Stubbed TypeScript engine suite: **13 passed**. No live model providers were called.
- Frontend typecheck passed. Frontend unit tests: **87 passed, 1 failed**. The known graph-label readability assertion still reports 9.6 px against 12 px.
- `git diff --check` passed. The installed host Ruff check passed for the changed backend areas.
- PostgreSQL 18 was started on an isolated local port. Automatic approval review rejected the migration/test command because it cited the previous documentation-only restriction. The isolated cluster was stopped, and no migrations or DB-backed tests were executed. No live or shared database was touched.
- Backend integration regressions were authored for threshold persistence, null-score override, graph and bank work without student traffic, release association and document-job replay. Full acceptance remains unverified, including empty/populated migrations, immutable writes and role checks, concurrency, stale leases, full tutor permission boundaries, and live/browser end-to-end. The known graph-label failure was left intact.

### Frontend guidance and scope

Followed `AGENTS.md`, `Notch-Demo/frontend/AGENTS.md`, `Notch-Demo/RULES.md`, `Notch-Demo/DEMO-AGREEMENTS.md`, `Notch-Demo/SCREEN-MAP.md`, `Notch-Demo/shared/COMPONENTS.md` and the shared layout and token conventions in `Notch-Demo/frontend/app/{globals,notch-tokens,notch-type}.css` and `Notch-Demo/frontend/components.json`. Reused the Instructor Portal shell, loading components and existing confidence review cards, and kept live requests in `Notch-Demo/frontend/services/{api-mode,api-client,api-types}.ts`. The older `Notch-Demo/shared/ARCHITECTURE.md` describes demo-only integration. The later frontend README and live code govern the API-backed sections. No new visual system, routes, fictional academic values or Student Portal redesign were introduced. The student changes only bind tutor purposes on the existing chatbot and explanation actions.

### Files changed

- `apps/knowledge/auto.py`
- `apps/knowledge/confidence.py`
- `apps/knowledge/management/commands/run_publication.py`
- `apps/knowledge/migrations/0002_concept_review_history.py`
- `apps/knowledge/migrations/0003_publication_work.py`
- `apps/knowledge/models.py`
- `apps/knowledge/publication.py`
- `apps/knowledge/services.py`
- `apps/knowledge/tests/test_auto.py`
- `apps/knowledge/views.py`
- `apps/learning/api.py`
- `apps/learning/learning_page.py`
- `apps/learning/serializers.py`
- `apps/learning/tests/test_d43_events.py`
- `apps/learning/tests/test_learning_page.py`
- `apps/staff/bank.py`
- `compose.yaml`
- `docs/backend/concept-approval-p0.md`
- `docs/backend/decisions.md`
- `docs/backend/openapi.yaml`
- `engine/schemas/tutor_answer.payload.json`
- `engine/src/confidence.ts`
- `engine/src/handlers.ts`
- `Notch-Demo/frontend/features/instructor/semester/live-confidence.tsx`
- `Notch-Demo/frontend/features/student/portal/chatbot.tsx`
- `Notch-Demo/frontend/features/student/portal/learning/explanation.tsx`
- `Notch-Demo/frontend/services/api-client.ts`
- `Notch-Demo/frontend/services/api-types.ts`
- `Notch-Demo/frontend/tests/api-client.test.ts`

## 9. Final authorization refinement and isolated verification

### Worker consent

`apps/jobs/migrations/0003_tutor_consent_guard.py` adds a boolean-only PostgreSQL function. Django stamps the tenant and current consent version on the queue record in `apps/jobs/service.py`. The guarded SQL resolves the account, learner and authoritative active consent from the existing records. It requires the matching tutor job, live claim token, unexpired lease, tenant context, active learner and configured consent version. The engine gets EXECUTE only, with no new SELECT grant on account, learner or consent tables. Public execute is revoked. `db/sql/engine-grants.sql` preserves the function grant and P0 retry-column grants when the existing role setup is reapplied.

`engine/src/handlers.ts` uses `engine/src/tutor-consent.ts` before tutor retrieval and immediately before each provider operation, including document-mode embeddings. Missing or withdrawn consent terminates the job as `consent_required`. A database or authorization verification failure becomes `consent_unavailable` and follows bounded worker retry. Both paths are fail-closed. Django retains submission, delivery and consumption checks. A withdrawal committed after the final consent query and provider dispatch cannot retract an already-started provider request. Later result delivery and official explanation consumption recheck consent.

Configure identical `CONSENT_VERSION` values for Django and the engine. Queued pre-refinement jobs lack authoritative binding and fail closed, so users should resubmit under the current configuration. Deploy the function migration before starting the refined engine. History keeps database UPDATE and DELETE guards. No engine grant permits history mutation or truncation. The isolated test database owner can truncate fixtures during Django test cleanup.

### Completion-phase files

- Worker and queue: `apps/jobs/migrations/0003_tutor_consent_guard.py`, `apps/jobs/service.py`, `engine/src/{tutor-consent,handlers,errors}.ts`, `engine/schemas/tutor_answer.payload.json`, `db/sql/engine-grants.sql`, `compose.yaml`.
- P0 acceptance and test compatibility: `apps/knowledge/migrations/0002_concept_review_history.py`, `apps/knowledge/tests/test_auto.py`, `apps/jobs/tests/{conftest,test_engine_kinds,test_services}.py`, `apps/learning/tests/test_d43_events.py`, `engine/test/tutor-consent.test.ts`.
- Documentation: `docs/backend/{decisions,engine-payloads,concept-approval-p0}.md`.

### Execution evidence

- Disposable PostgreSQL 18 on `127.0.0.1:55439`, data directory `%TEMP%/notch-p0-final-64af2`. Each authorized database command verified the matching `SHOW data_directory` result before carrying out work. The Django settings were set to that loopback host and port using the new isolated database role. The engine was run with a fake provider. No shared database or live model provider was used.
- Empty database migrations passed, including `jobs.0003` and `knowledge.0002–0003`. Django migration drift check reported no changes.
- A second dedicated database was populated at the pre-P0 knowledge migration level. After migration, assertions verified the prior graph release, approved question, published concept IDs, recorded rejection and absence of fabricated historical review fields.
- A clean focused PostgreSQL suite covering knowledge, jobs, learning APIs and domains finished with **301 passed**. A separate run of the knowledge suite finished with **19 passed**, including threshold lock contention, database append-only guard enforcement and background recovery without student traffic. Initial reuse of a previous test database retained unmanaged fixture rows. The clean run used a new database. The Windows engine subprocess test helper needed an explicit null stdin so the stubbed executable could start.
- The engine unit suite finished with **15 passed**. The consent unit cases verify no provider invocation on denial or temporary verification failure, plus fresh verification before each modeled operation.
- Existing frontend typecheck and unit baseline from implementation verification remains **87 passed, 1 failed** at 9.6 px versus 12 px. No completion-phase frontend code changes were made. Live Playwright against local Django and the disposable database ran five cases. The incorrect-password UI passed. The four student, instructor and advisor navigation/settings cases failed. The Windows test copy used the existing Webpack fallback and logged instant-navigation validation failures. The failing cases did not establish loading, pending, success and authorization UI behavior across the affected P0 screens.

### Decision status

| Decision | Verified and remaining |
|---|---|
| P0-1 | PostgreSQL tests cover equality, prospective changes, persistent review and lock contention. Populated upgrade preserves the older release. Explicit reconsideration remains outside the public API. |
| P0-2 | Database-backed override validation and null score preservation passed. Worker completion and retry cases are listed with the final test results below. |
| P0-3 | Engine consent refinement implemented with role-restricted SQL and per-operation checks. PostgreSQL and worker cases cover allowed and denied claims, queued withdrawal, missing consent, withdrawal before retry and result denial. Temporary verification failure is exercised with a deterministic stub. The dispatch race remains as documented. |
| P0-4 | PostgreSQL tests reject mutation of history, and release links and legacy preservation were exercised. Runtime engine roles do not have history mutation grants. |
| P0-5 | Separate graph and bank background execution, recovery, prior release preservation and student paths were exercised in PostgreSQL tests. Full browser acceptance and production-like deployment remain separate checks. |


Additional final reruns, with overlapping test selections:

- **15 PostgreSQL/engine integration tests passed** in `apps/jobs/tests/test_engine_kinds.py` before the final protected-exam parameter expansion. This includes successful document and official generation with a model stub, denials with no engine result or charged tokens, the actual engine role's tenant/claim guard, partial scoring recovery, and three-attempt exhaustion. The successful concept retained its original attempt. The second concept succeeded on retry. The third remained unscored.
- **22 targeted PostgreSQL tutor and consent tests passed** after the final protected-exam and eligibility cases were added. They covered both protected-exam purposes, stale graph releases, actual material-rights revocation, wrong tenant and old form version, and withdrawal before delivery. The run deselected 29 other tests.
- The focused real-backend browser run reached the student chatbot's pending state, withdrew consent through Django, and received 409 when the job polled. The UI initially showed a generic failure. This was corrected using the existing shared tutor feedback in `Notch-Demo/frontend/features/student/portal/{chatbot.tsx,learning/explanation.tsx,learning/tutor-shared.tsx}`, with bilingual consent-specific feedback and no layout change. Semester Preparation and its authenticated confidence endpoint were visible in the focused browser run.
- After that feedback change, frontend typecheck passed again. The frontend suite remained **87 passed, 1 failed**, with the unchanged 9.6 px versus 12 px graph-label assertion.

- The focused browser rerun finished **2 passed** after the consent feedback fix. It covered the live chatbot's pending response and consent-specific alert after withdrawal, and the existing Semester Preparation view and successful confidence GET. The broader smoke remains **1 passed, 4 failed** on route expectations and Instructor settings visibility. Full browser coverage of evaluation/override and successful official answer rendering remains open.
- The verified disposable PostgreSQL server was stopped after testing. No shared or production database was used. No live AI calls, commits, pushes or deployments were performed.

**Deployment readiness:** The P0 backend and consent refinement are verified on the exercised isolated paths. Hold deployment pending resolution or owner disposition of the broader browser failures and the known graph-label regression. Treat the final provider dispatch race as an explicit operational boundary. Roll out the SQL guard before the engine, keep the current consent version aligned in both processes, and let old unbound queued jobs fail closed.


## 10. Frontend stabilization

### Reproduced baseline and corrective action

The browser baseline used the exact pre-P0 frontend at `2edb1a8` against the same disposable local backend/browser harness. It reproduced **1 pass and 4 failures**. A comparison of the relevant route, navigation and component sources also showed that P0 did not introduce these differences.

| Original smoke | Expected by old test | Observed baseline behavior and cause | Classification and correction |
|---|---|---|---|
| Student sign-in and practice | Sign-in opens `/student/courses`, then an older Learning path CTA and radio-based practice UI. | Sign-in opened `/student`, the explicit `homeFor` destination. The existing home has a live enrolled-course card, the course opens Progress by default, and current practice choices are buttons. | **Outdated test.** Start at the existing home, open the actual course card, assert displayed objectives and use Continue learning. Retain the real server grading, session-only persistence and sign-out assertions using the Account menu. |
| Student cannot open staff portals | Sign-in first opens `/student/courses` before the test exercises both role gates. | It opens `/student`, so the test stopped before visiting either protected route. | **Outdated test precondition.** Keep both denial assertions and use the current home as the sign-in checkpoint. |
| Instructor settings and review | The sidebar Settings link opens course strictness, with a Course settings heading, Save button, and Review queue link. | Settings opens account preferences. The real course rule remains on `/instructor/settings` in the AI tutor style card. The live approval destination is Pending Approvals. | **Outdated recorded flow.** Visit the existing course rules route, verify the API-backed setting changes and persists after reload, and follow Pending Approvals. Keep account settings navigation intact. |
| Advisor sign-in and caseload | The cold browser reaches `/advisor/ad2` within 5 seconds and shows a Caseload heading. | Login returned HTTP 200, but the cold Windows Next.js dev run was still on `/login` when the timeout expired. The declared destination is already `/advisor/ad2`. With a longer bounded observation the redirect reached that endpoint, where the current live panel is titled Your caseload. The instructor denial also uses its own existing alert. | **Environment-sensitive timeout and outdated selectors.** Allow a bounded first portal navigation while retaining the exact URL, assigned student and role isolation assertions. Use the live panel label and the specific instructor denial alert. |

### Graph readability

Commit `36c5567` increased graph card dimensions and layer spacing while leaving titles at 14 px. It also reduced the desktop canvas height. At the unchanged fit settings, the unchanged unit fixture produced a 9.6 px title at 0.68 zoom. The rendered title had its own hardcoded 14 px class, so changing the tested constant alone would have left the child label unchanged.

The patch uses the shared 18 px title size in the rendered title, adjusts card vertical padding for the existing two-line layout, and restores desktop canvas space while preserving the smaller-screen height. The layout bounds, layer order, fit/pan/zoom controls, concept type distinctions and edge styling keep their existing behavior. The browser regression now measures the actual title's computed font size after scaling. Both tests keep the original 12 px requirement.

Frontend stabilization files: `Notch-Demo/frontend/features/instructor/approvals/knowledge-graph/model.ts`, `Notch-Demo/frontend/features/instructor/approvals/knowledge-graph/graph-canvas.tsx`, `Notch-Demo/frontend/tests/browser/{live-django,live-graph}.spec.ts`, and this verification report. No P0 backend, live API contracts, mastery, learning workspace, or demo/live data-boundary code changed in this phase.

### Final verification and readiness

| Check | Before stabilization | After stabilization |
|---|---|---|
| Frontend unit suite | 87 passed, 1 failed | **88 passed**. The original 12 px assertion passes with approximately 12.3 px at the fixture's unchanged zoom. |
| Frontend TypeScript | Passed | **Passed** |
| Broader Chromium smoke with real Django | 1 passed, 4 failed | **5 passed**, including Django grading, both staff boundaries, course setting persistence and assigned advisor caseload. |
| Focused P0 Chromium smoke with real Django | 2 passed following the authorization refinement | **2 passed**. Queued tutor feedback becomes a consent-specific denial after withdrawal. Semester Preparation reaches the authenticated confidence endpoint. |
| Rendered 19-concept graph | The baseline had a smaller desktop canvas, and the unstyled Windows fallback harness reported zero canvas height | **1 passed** with Tailwind compiled in the temporary Webpack copy. The test measured the real title after initial fit, manual fit, graph/list switching and resize, and checked the canvas bounds. |
| Git diff whitespace check | Passed | **Passed** |

The browser runs used only the disposable Django/PostgreSQL environment or intercepted fixtures for the graph. The disposable server was confirmed no longer running. No live AI calls or shared database writes were made. Next.js emitted instant-navigation diagnostics in the Windows dev harness. The primary Turbopack release build and deployment environment were outside this verification. No temporary browser configuration or test-only dependency was added to the repository.

**Deployment readiness:** The requested frontend stabilization checks are green and the frontend hold described in section 9 has been addressed. The previously verified P0 backend behavior remains in place. Normal deployment checks and owner authorization still apply. No commit, push or deployment occurred.

## 11. Final checkpoint

The production build check used Next.js 16.4.6, the repository lockfile, live API mode and a clean temporary Windows copy of `Notch-Demo` from baseline `2edb1a8` with the current tracked frontend edits applied. The backend and browser results in sections 9 and 10 are prior verification. This checkpoint did not use an application database or a model provider.

| Check | Result |
|---|---|
| Configured build, `npm run build` | **Failed on Windows (exit 1).** The `turbopack.resolveAlias` entries in `Notch-Demo/frontend/next.config.ts` use `path.resolve` for React and React DOM. On Windows those become absolute drive-letter paths. Turbopack rejects both with `windows imports are not implemented yet`. The alias configuration is unchanged from the baseline. |
| Webpack fallback, `npm run build -- --webpack` | **Build passed (exit 0), including TypeScript and 74/74 static pages.** The output CSS retained `@tailwind utilities` and omitted the graph's `68vh` utility. The repository registers Tailwind through a Turbopack-only loader in `Notch-Demo/frontend/next.config.ts`. The separate Tailwind step used for the rendered graph in section 10 applied only to that temporary verification copy. This fallback is insufficient for release styling as configured. |
| Production container build | Unverified in this environment. `Notch-Demo/Dockerfile` uses the configured `npm run build` in live mode. |

### Working-tree review

Compared with `2edb1a8`, the P0 candidate comprises 36 modified tracked files and eight intended new files, including this report. The reviewed changes cover P0 migrations, services, permissions, worker scheduling, API contracts, frontend bindings, regression tests and documentation. The frontend manifests, lockfile and Next configuration are unchanged. No build output or temporary browser configuration is part of the candidate. The staging area is empty and `git diff --check` passed.

Keep these 13 unrelated untracked files out of the proposed commits. They were left in place.

- `AUDIT-SUMMARY.md`, `DECISION-COMPLIANCE.md`, `IMPLEMENTATION-ROADMAP.md`, `KNOWN-RISKS.md`, `WORKFLOW-GAPS.md`
- `pass-1-url-registration.txt`, `pass-2-frontend-routes.txt`, `pass-3-relevant-tests.txt`, `pass-4-frontend-integration.txt`
- `project_structure.txt`, `repository-audit.txt`, `repository-code-review.txt`, `Notch_Student_Portal_Codex_Package.zip`

### Proposed commits

1. `feat(p0): enforce concept approval, publication, and tutor authorization` — schema, worker, consent guard, Django and engine code, live API bindings and feedback, associated tests, decision register and API contracts. Keep cross-layer schema and contract changes together.
2. `fix(frontend): restore graph label readability and update browser smoke coverage` — graph model and canvas plus the broader Django and rendered graph smoke specs.
3. `docs(p0): record final verification and release gates` — this verification report.

**Release hold:** Verify the configured build and compiled styles on the intended Linux/container target before release. The local Webpack fallback leaves an identified CSS gap. Follow the rollout order in sections 4 and 9, including installing the database consent guard before updating the engine and keeping the consent version aligned. The remaining browser coverage limits and provider dispatch race are recorded in section 9. Owner approval covers the local checkpoint commits. Push and deployment still require separate authorization.
