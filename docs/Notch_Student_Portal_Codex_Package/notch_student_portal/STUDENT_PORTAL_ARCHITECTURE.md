# Notch — Student Portal Architecture & Integration
Version 1.0 • 4 December 2026 • Logical target; verify actual physical schema

## 1. System boundary
Django system of record; Next.js/React/TS clients; existing restricted TypeScript worker and pinned reference/tilwa; PostgreSQL shared layered schemas. No second academic DB, FastAPI service, new queue or autonomous LLM router. Logical modules may be functions/services within existing apps, not independent microservices.

```mermaid
flowchart TD
  I[Instructor portal] --> D[Django authenticated APIs]
  S[Student portal] --> D
  D --> A[Academic services and release policy]
  D --> L[Learning session orchestration]
  A --> K[Released knowledge and approved bank/materials]
  L --> M[Student Model aggregation]
  L --> R[Adaptive router]
  R --> P[Presentation eligibility and ranking]
  L --> E[Practice and evidence processing]
  E --> T[Model independent tracing interface]
  T --> M
  P --> J[Existing job service]
  L --> J
  J --> W[Restricted TS worker / RAG]
  A --> DB[(Shared PostgreSQL)]
  L --> DB
  J --> DB
  K --> R
  M --> R
```

## 2. Ownership and database layers
L0 pinned Tilwa migrations 001–010 and records, L1 unmanaged Django mappings (managed=False), L2 Django managed application records. Preserve RLS, tenant contexts, guarded RecordRepository (D23), staff-only account provisioning and D35 audited evidence exception. Verify actual Postgres 18 configuration vs older D1 16 wording. No original migration edits, raw unrestricted writes or duplicate authorities.

| Domain | Authority | Student access |
|---|---|---|
| Catalog/course/lecture/enrollment | existing accounts/courses/academic services | authorized enrolled scope |
| Objectives, graph relations/releases | Knowledge Model | released relevant structure |
| Material/evidence/rights | staff/material service | permitted model/display access distinct |
| Question revisions/families | instructor bank | server delivery only |
| Preferences | accounts/learner preference service | own authenticated writes |
| Session/delivery/attempt/event | learning service | own authorized interaction |
| Mastery/snapshots | tracer/evidence service | own authorized summary; no direct writes |
| Routing/review/diagnosis | learning policy | accept/override when advisory |
| Activity versions/instances | controlled generation/learning services | eligible own instances only |
| Jobs | Django queue + restricted claim worker | authorized results only |

Logical relationships: enrollment links learner/course; lecture contains objectives through published graph; objective links eligible evidence/question revisions; learner session references objective/release and selected content versions; delivery references item revision/family; validated attempt/event updates mastery and routing; diagnosis references original session and prerequisite objective, warning and eligible evidence; content instance references template/version and session. Cardinalities/foreign keys must come from actual schema. No duplicated academic IDs. Stable versions preserve historical meaning, not revoked access.

## 3. Existing records and code to map
Audit reports nb_learner, nb_consent_record, nb_learning_session, nb_interaction_event, nb_mastery_snapshot, nb_routing_decision, nb_delivery, nb_review_schedule, nb_exam_plan, nb_advisor_note, nb_scope_miss_counter. D44 nb_diagnosis_episode historically specified but absent. Inspect actual models, migration heads, reference records, schemas and permissions. Potential missing capability: content/template revisions, instance resume, explanation history, session overrides, effectiveness/misconception derived state. Prefer existing records or derived queries; add owned records only when justified.

Inspect apps/accounts/{models,services,urls,serializers}.py; apps/courses; apps/knowledge; apps/staff/{bank,bank_catalog,publishing,uploads}.py; apps/reference; apps/learning/{models,api,learning_page,lectures,urls,serializers,exam_bank}.py; apps/learning/domain/{bkt,evidence,mastery,path,prerequisites,qms,review,exam,gain}.py; apps/jobs; engine/src; Notch-Demo/frontend; docs/backend/openapi.yaml, STATUS.md, decisions.md, data-model.md, event-schema.md and engine-payloads.md (locate exact paths). Historical path list not proof of current checkout.

## 4. API mapping (operations, not invented endpoints)
Existing /api/v1 prefix; auth/csrf, auth/login, /me, /me/preferences, consent, /me/data, courses/enroll per actual URL and method. Inspect PracticeView, AttemptView, HintView, PathView, ReadinessView, NextView, PrerequisiteWarningView, learning structure/session, tutor jobs, exam services. Reuse existing serializers and Band/EvidenceBand distinction. New operations only for genuinely uncovered capabilities: consolidated workspace context, resume, eligible content versions/configuration, instance events, diagnosis start/outcome/exit, remediation reassess/return, progress summary. Use actual authoritative IDs; never introduce illustrative IDs as data.

Conceptual response (map to existing schemas):
```json
{"session_id":"existing-session-id","objective_id":"existing-objective-id","release_id":"existing-release-id","knowledge":{"mastery_estimate":0.35,"evidence_status":"existing-enum","model_version":"configured"},"recommendation":{"action":"diagnostic","reason":"significant_prerequisite_gap","target_objective_id":"existing-prerequisite-id","override_allowed":true},"presentation":{"eligible_types":["worked_example"],"selected_type":"worked_example"}}
```
Do not introduce a second routing contract if existing RoutingDecision covers this. Version and validate changes; preserve clients. Server derives learner/tenant, course authorization and evidence eligibility, never trusts client claims. Typed error states, 404/403 per existing privacy contract, 423 protected exam, 202 async tutor; exact status contracts per actual code.

## 5. Academic release and generation authorization
Separate concept threshold/revision decision, graph release, evidence-page approval, explicit material publishing and model/display rights, question/activity approval. Score at or above instructor threshold may auto-approve concept if all other gates pass; low score review; failed score never fake a score, preserve justified override policy. Concept approval does not auto-publish material/evidence. Recheck rights at retrieval, generation, delivery, resume and citation view; material change invalidates affected cache/reuse. A graph link is not cross-course permission. Published source containing unreleased concepts is a known boundary needing latest policy verification; fail closed for unresolved scope rather than invent access. No staff-only PDF endpoint used for student display.

Generated activity data: type/template revision, objective, content revision, source references, safe configuration, evidence policy. Mandatory schema/grounding/academic/safety validation; confidence gate only after pass. Low confidence/manual-only pending review, invalid output withheld. No raw generated code, no unvalidated scored items. Reuse cache only for matching context/rights/version and privacy scope. Student-specific variants cannot leak. Fallback to authorized validated content or unavailable state. Worker uses minimal job payload and existing claim/lease/retry/idempotency infrastructure.

## 6. Evidence and academic routing
Server delivery → answer grading → assistance/family filtering → eligible immutable event → tracing update → routing decision. Use existing atomic transaction/constraints; retry returns existing result, not duplicate evidence. Concurrency: stale versions revalidate, no double progression; commit before recommendations. D22 mastery first unassisted per family, learningGain exception. D43 derived confidence and warning thresholds in Decisions; pre-answer p_predicted only before answer, not post hoc. No automatic mastery from clicks, hints, reading or simulations. Only explicitly validated scored activity evidence after policy approval. Completion separate. Misconceptions suspected/confirmed/resolved are proposed; tutor observation may suggest but not confirm. No duration or answer text in standard event payload. Effectiveness derived by joining next eligible attempts (D43), not stored helped flag.

Router: authorization and mandatory constraints → prerequisite significance/confirmation → mastery and coverage → suitable next action; advisory override recorded. No hardcoded prototype thresholds; preserve D43 existing rules. Diagnosis episode proposed state machine:
```mermaid
stateDiagram-v2
  [*] --> Recommended
  Recommended --> Overridden
  Recommended --> DiagnosticActive
  DiagnosticActive --> Confirmed
  DiagnosticActive --> NotConfirmed
  DiagnosticActive --> Inconclusive
  DiagnosticActive --> Exited
  Confirmed --> RemediationActive
  Confirmed --> Exited
  RemediationActive --> Resolved
  RemediationActive --> Unresolved
  RemediationActive --> Exited
  Resolved --> ResumeOriginal
  Unresolved --> ResumeOriginal
  NotConfirmed --> ResumeOriginal
  Inconclusive --> ResumeOriginal
  Exited --> ResumeOriginal
  Overridden --> ResumeOriginal
```
Map to D44 existing contract before schema change; original target always visible, depth two prerequisite levels D43, cycle/repeated-intervention prevention; insufficient bank/source coverage yields inconclusive/unavailable; exit does not mark resolved. Preserve return position across interruption and revalidate on release change.

## 7. Tutor and RAG contract
D13 stateless v1, D43/D44 optional objective/style (analogy vs real_world distinct). Current evidence and mastery only plus approved context; activity step and prior conversation input require explicit review. No tutor_memory. Authorized retrieval → rank → answerability → grounded generation → citation/policy verification → answer or refusal. Source citation identifies evidence/material revision/page with separate display rights. D40 async 202 and UUID idempotency; poll permission rechecked. D16 active protected exam blocks tutor. D21 question text exception in job payload purged 24h after completion; verify scheduler. Aggregate scope miss counters keyed course/objective/day/reason; no learner id/question text. No standalone instructor monitor. Student context cannot authorize worker unrestricted access.

Consent: check submission, live claim/current consent immediately before each provider call including embeddings, delivery, consumption. Latest shared report says both tutor modes now check boolean-only own live claim + tenant; no direct profile/history access. Missing/withdrawn ends without call, temporary verification errors bounded retry. Reverify actual implementation and apply equivalent policy to new AI handlers. In-flight provider call cannot be retracted. Separate research consent; apply D14 delink default and D20 erase privileged function. Never store unapproved free text in learner events.

## 8. Migration and release checks
WP0 targeted map of current commit and migrations; preserve pinned reference and instructor workflow. Additive owned migrations only after mapping; test clean database and populated upgrade with prior releases, student history, approval thresholds, reference data; rollback/recovery plan; no destructive reset or shared production writes. Concurrent operations, tenant/RLS, consent, stale release, failed scoring, invalid output and idempotency tests. Record exact commit, test commands/results, skipped tests and blockers. Historical audit and later targeted P0 fixes not equivalent to current end-to-end readiness. Browser and graph-label regression are release blockers. No deployment without explicit authorization and verified gates.
