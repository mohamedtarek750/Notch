# Notch — Implementation Plan and Acceptance Tests
4 December 2026 • Work packages, not a deployment authorization

## Execution model
WP0 is a targeted mapping step inside Codex, not another broad audit to send back to the user. Record current commit, actual paths, compatible contracts, missing functionality, conflicts and test baseline. Proceed on compatible work without waiting for a new prompt; flag only decisions that materially change scope, academic policy, privacy, instructor authority or destructive migration. Keep instructor team changes intact; work on a dedicated branch, inspect dirty tree and avoid unrelated rewrites. Use current repository instructions and tests. No deployment or destructive production actions.

## Work packages
| WP | Deliverable | Dependency | Acceptance gate |
|---|---|---|---|
| 0 | Current contract mapping and regression baseline | Checkout | Actual route/model/migration/role/decision mapping; distinguish implemented, partial, missing, divergent, unverified |
| 1 | Live account, course, consent, preferences | 0 | Staff provisioning, authorized enrollments, persistent preferences, consent separation |
| 2 | Live three-panel workspace, session/resume | 1 | Released roadmap, current context, advisory override, no demo fallback |
| 3 | Student Model aggregation and tracer adapter | 0 | Preserve existing mastery evidence and baseline; normalized model interface, no fabricated confidence |
| 4 | Adaptive router and diagnosis episodes | 2,3 | D43 policy, D44 workflow, bounded interventions, stable return context |
| 5 | Personalized content and activity registry | 2,3 | Eligibility/ranking, grounded generation, approvals, one working simulation, versions and fallback |
| 6 | Embedded and standalone practice/remediation | 4,5 | Existing delivery/attempt/hint integration, adaptive practice and validated recovery |
| 7 | Tutor and academic support | 2, authorization gates | Async polling, supported style, citations, refusal, consent and exam block |
| 8 | Remaining pages | relevant core services | Home/courses/progress/settings, exam preparation; unsupported academic features deferred |
| 9 | Cross-portal tests and release readiness | all relevant | Live browser tests, migration upgrades, authorization and graph regression gates |

WP2–7 can be developed incrementally with typed contracts. Deliver a vertical slice (one authorized course/lecture with existing bank and approved content) before broad activity coverage. P0 product priorities: accounts, course access, workspace, preferences, tracing integration, practice, diagnosis/remediation, tutor, progress, one interactive simulation. P1: broader activity library, standalone practice refinements and exam preparation UI. P2: branching scenarios, visual authoring builder, learned ranking. Existing exam functionality is preserved throughout. Product priority labels are not audit P0 security issues.

## WP0 mapping checklist
For each feature record source spec ID, current implementation path, endpoint/serializer, database owner/record kind, authorization and privacy gate, test coverage, gap and minimal planned change. Inspect actual decisions and STATUS, schema and RLS, current git status/commit, latest P0 changes, worker claim and roles, frontend demo/live split, test commands. Reconcile D1/D17 Postgres version, D35/D36 publishing, graph-vs-source scope, D44 diagnosis, D21 scheduled purge, data export, graph readability and browser test failures. Do not assume historical gaps still exist or targeted fixes prove all gates passed. If runtime dependencies missing, document blocked tests; do not mark pass.

## Functional acceptance matrix
All cases below are required where capability in scope; each should map to automated tests with actual expected outcomes. Do not mark as passed from mock-only evidence.

| ID | Test scenario | Expected behavior |
|---|---|---|
| A01 | Provisioned student logs in, first access | Existing session auth/CSRF, only own courses, optional preferences persisted |
| A02 | Student changes global preferences, then temporary choice | Global persists; temporary choice isolated; no silent profile overwrite |
| A03 | Student requests another learner or tenant session | Denied by server and DB policy |
| A04 | Instructor publishes eligible graph revision | Enrolled student sees released structure, stable IDs |
| A05 | Low-confidence concept, failed score, threshold changed | Existing threshold/review rules preserved, failed score not fabricated, historical release safe |
| A06 | Material uploaded but unpublished, evidence rejected | Not delivered or passed to model; concept approval cannot grant rights |
| A07 | Source rights revoked after session begins | Future retrieval/resume/citation rechecked; no unauthorized old cache |
| A08 | Student opens/resumes lecture | Valid position, version, authorized content and context restored |
| A09 | No previous evidence | Not assessed/low confidence; learning not blocked |
| A10 | Significant suspected prerequisite gap | Recommend diagnostic with reason and override |
| A11 | Minor suspected gap | Contextual support, no forced interruption |
| A12 | Student overrides warning | Record approved event; no gap resolution claim |
| A13 | Diagnostic confirms/does not confirm/inconclusive | Eligible evidence drives outcome, correct return or remediation |
| A14 | Remediation of reference prerequisite | Authorized relevant source and bank; original target stays visible |
| A15 | Nested gaps, cycle, exhausted diagnostic bank | Depth 2 bound; no endless loop; unavailable/inconclusive |
| A16 | Interrupt remediation and resume | Original target and authorized state restored; exit not resolved |
| A17 | Two different student states same objective | Eligible presentations and question selection differ when appropriate |
| A18 | Switch presentation/depth or save alternate | Preserve progress/mastery; revalidate content/version; preference remains temporary |
| A19 | Generated content fails validation with high confidence | Withhold; approved fallback or controlled unavailable |
| A20 | Low-confidence valid content | Review required, not delivered pending approval |
| A21 | Unsupported generated type or executable payload | Reject; no arbitrary execution |
| A22 | Interactive simulation control and keyboard alternative | Works, bounded inputs, exploration not mastery |
| A23 | Repeat normal activity events | No constant reroute; meaningful events only, explain major adaptation |
| A24 | Deliver practice question | Eligible approved revision; no answer key exposed |
| A25 | Submit and retry/concurrent attempt | Backend grades; once-only evidence/mastery; correct transactional outcome |
| A26 | Assisted answer or repeated family | D22 independent mastery exclusion/dedup; learningGain exception maintained |
| A27 | Arabic practice representation | English concept IDs; same underlying item/family evidence; RTL |
| A28 | Practice pool exhausted or session ended | No false mastery; distinct completion |
| A29 | Replace tracer adapter in test | Frontend/router consume normalized contract; no raw BKT dependence |
| A30 | Tutor request and duplicate retry | 202/poll, UUID idempotency, correct objective-bound result |
| A31 | Tutor no_evidence vs out_of_scope | Controlled refusal, aggregate counts by reason without question text/learner ID |
| A32 | Protected exam active | Backend 423; no tutor assistance leak |
| A33 | Consent absent/withdrawn at submit, dispatch, embedding, delivery, consumption | No new unauthorized provider call or result; temporary errors bounded retry; in-flight limitation documented |
| A34 | Tutor retention/erasure/export | 24h completed job purge verified, privileged erasure, configured withdrawal, applicable exports |
| A35 | Worker restarts, stale lease or another tenant | Own live claim only; bounded retries; no duplicated apply/broad profile access |
| A36 | Live browser state with unavailable backend | Explicit error, no demo data or simulated mastery |
| A37 | Mobile/keyboard navigation | Usable learning-first layout, drawers, focus and accessible activity controls |
| A38 | Existing instructor material/review/bank/graph workflows | No regressions; actual graph-label tests pass |
| A39 | Fresh install and populated upgrade | Preserved academic releases, review policy, identities and learning history; RLS/grants intact |
| A40 | Course-end flow, exam plans, review schedule | Preserve existing D19 capabilities and tests |

## Verification and deliverables per WP
Run relevant unit/domain tests, PostgreSQL integration tests, worker tests, typecheck/build and live browser tests. Include tests for permission denial, retries, version change and consent. Use isolated representative fixtures; never mutate real user data. Report exact commands, actual results, skipped/blocked tests and known failure baseline. Changes include code, tests, additive migrations if justified, updated OpenAPI/schema and decision notes. No secrets in report. Keep production readiness separate from local feature completion.

## Final release gate
All in-scope acceptance tests pass or explicitly approved scope exceptions; no unresolved authorization defects; populated migration verified; actual browser workflows pass; graph label regression resolved; retention scheduling and data rights verified; no unsupported claimed research results. User/team explicitly authorizes deployment separately. Remaining research work: model selection, calibrated mastery/evidence, personalization effectiveness, diagnostic stopping and learning gain evaluation. Do not block compatible frontend development on research; do not silently freeze research outputs.
