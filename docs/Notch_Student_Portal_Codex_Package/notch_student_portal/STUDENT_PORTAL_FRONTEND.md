# Notch Student Portal — Frontend Specification
Version 1.0 • 4 December 2026

## Design direction
Use the original three-panel learning reference as the foundation. Reuse the existing Notch frontend design tokens, branding, navigation and accessible components; do not replace the instructor interface. Proposed visual direction is calm academic typography, generous spacing, distinct learning/attention states, and a dominant middle learning region. Avoid excessive dashboards, decorative charts, graph visualization and fixed learning-style labels. Example wireframes are conceptual and not production data.

## Navigation and page contracts
| Page | Content and interaction | Authority and failure states |
|---|---|---|
| Login/first access | Staff-provisioned account, applicable privacy/consent, optional initial preferences, authorized enrollment; initial diagnostic per policy | Accounts; no self-registration, no bundled research consent, recover authentication failure |
| Home | Resume last valid session, next recommendation with reason, enrolled courses, knowledge/completion summary, supported announcements | Learning/courses/Student Model; no fake progress; distinguish no history from unavailable |
| My Courses | Current and past authorized enrollments; course title and completion | Catalog/enrollment; empty or denied state |
| Course Overview | Released lecture list, recommended next lecture, authorized resources, assessments, course progress | Academic release and learning services; pending/revoked resources unavailable |
| Learning Workspace | Three panels; adaptive lesson, practice, tutor and prerequisite support | Session orchestration, graph releases, evidence; see below |
| Practice | By lecture/concept, targeted weakness, prerequisite review, mixed revision | Same bank and delivery service as embedded practice; insufficient coverage state |
| Exam Preparation | Existing exam plans, readiness with uncertainty, targeted review, mock exam, results | Existing exam services/blueprint; protected assessment restrictions |
| My Progress | Completion separate from mastery; evidence sufficiency, concept status, review recommendations, permitted history | Backend summaries; no arbitrary precision or demo mastery formula |
| Academic Tasks | Authorized announcements and existing academic schedule if available | D15/D18/D19: SIS, submissions, feedback, attendance infrastructure not new v1 scope; omit unsupported controls |
| Settings | Global/eligible concept preferences, tutor mode, supported practice language, accessibility, applicable consent/export/erase/account | Existing preference/accounts APIs, server persistence, policy-specific privacy controls |

Global sidebar: Home, My Courses, Practice, Exam Preparation, My Progress; supported Academic Tasks conditional; Settings. Learning opens from course/continue and collapses general nav. Existing standalone tutor route may remain; contextual tutor is primary. Do not remove existing routes just to match this proposal.

## Desktop learning workspace
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ notch.  My Courses / Data Structures / Lecture 4    Saved    Exit session     │
├───────────────────┬───────────────────────────────────┬──────────────────────┤
│ LECTURE ROADMAP   │ CURRENT OBJECTIVE                 │ LEARNING ASSISTANT   │
│ Lecture: Recursion│ Understanding recursive execution │ [Tutor] [Academic]   │
│ ✓ Introduction    │ [Adaptive] [Visual] [Example]      │ Mode: Adaptive ▾     │
│ ▾ Fundamentals    │ Personalized explanation          │ Context: recursion   │
│   ✓ Base case     │ ┌───────────────────────────────┐ │ Student question     │
│   ● Recursive case│ │ Interactive call stack        │ │ Grounded response    │
│   ○ Termination   │ │ f(3) → f(2) → f(1) → f(0)     │ │ Source: Lecture 4    │
│   Concept practice│ │ [Previous] [Next step]         │ │ Suggest help         │
│ ▸ Execution       │ └───────────────────────────────┘ │                      │
│ ○ Lecture practice│ Knowledge checkpoint              │ Ask about objective  │
│ Review suggested  │ [Hint]              [Check answer]│ [Input] [Send]       │
└───────────────────┴───────────────────────────────────┴──────────────────────┘
```
Header: breadcrumbs, actual completion, save/resume status, exit. Suggested flexible widths ~20/52/28; adjust for readability, optional collapsing. Desktop panels independently scroll where appropriate; do not trap keyboard focus. Tablet collapses tutor; mobile center is primary with accessible roadmap and tutor drawers. Preserve session state across view changes.

Left: released hierarchy; sub-concepts only from published part_of links, no fabricated subnodes. Expand/collapse, selected objective, separate completion and knowledge status, next recommendation, warning and active remediation indicator. No graph or concept whiteboard. Clicking a valid objective checks readiness and authorization; advisory warning offers accept/override. Do not confuse mandatory assessment with advisory gap.

Middle: objective, permitted presentation controls, structured explanations, suitable interactive activity, checkpoint, feedback, next-action controls. Hybrid scrollable learning and focused steps. Render content type through registry, not generated HTML/JS; text and diagrams accessible. Formats/depth/guidance can switch among eligible options, no mastery reset, temporary choice stays temporary. Saved explanation alternatives only if still authorized. During generation preserve current content or use authorized fallback, never make blank screen look like completed learning.

Right: proposed AI Tutor and Academic Support tabs. Tutor mode adaptive by default, supported manual styles, current objective, citations, request status, safe refusal. Stateless backend; visible local messages do not imply persistent context. Academic tab uses authoritative objective, prerequisites, sources and next action; no independent AI mastery inference. Activity-context extension requires explicit approval. No tutor during protected exams. Citation viewer must check student display rights; staff PDF review endpoint is not a student source viewer.

## Interactive learning component contract
- Activity registry receives validated type, template/content versions, safe configuration and instance state. Reusable React/TS components; SVG where useful. Implement at least one genuinely working simulation (e.g. call-stack) with next/previous/reset and adjustable bounded input; no arbitrary executable generated code. Exploration events not automatically scored.
- Question renderer supports existing choice/transfer/critique selection contracts; no open text answers in v1. Server-issued delivery/choice IDs; no answer key in initial payload; backend grades. Hint request uses server assistance flags. Retry preserves operation identity. Arabic practice RTL with English technical names, same stable item identity; unsupported translations clearly unavailable.
- Feedback distinguishes incorrect, assisted, insufficient evidence and independent evidence. Completion never implies mastery. Next step based on backend reason, not local calculations.
- Tutor submit: UUID idempotency key, async 202 + poll; pending, success, no_evidence, out_of_scope, denied/423, failed and retry states. Bind response to original objective/session; late responses cannot appear under another concept. Consent withdrawal hides unauthorized results and stops future requests.

## Required workspace states
| State | UI behavior |
|---|---|
| Loading / first open | Skeleton and safe status; no demo substitute |
| Returning | Restore authoritative position and still-eligible version |
| Normal | Render selected explanation/activity/checkpoint |
| Generation pending | Preserve progress; approved fallback if available |
| Significant warning | Explain suspected prerequisite; diagnostic or continue |
| Low confidence | Unknown/monitor, no forced block |
| Diagnosis | Targeted questions; preserve original target, exit/override |
| Remediation | Left original roadmap remains; middle prerequisite content; tutor follows permitted prerequisite objective; explicit return |
| Ready | Recommend next target with reason; stay if allowed |
| Insufficient evidence | Explain need for more evidence; not a failure label |
| Exhausted pool | Coverage unavailable; no fake mastery |
| Unpublished/revoked | Withhold resource; show controlled unavailable state |
| Offline/interrupted | Preserve acknowledged progress; retry same operation safely; no pretend save |
| Protected exam | Block tutoring and other disallowed support |
| Consent/authorization denied | Fail closed, applicable settings or support path |
| Stale release | Revalidate session and explain changed availability |
| Error | Retry eligible action, return to prior safe content |

## Preferences UI
First access asks optional formats (visual, stepwise, practical, concise, theory), activities (simulation, guided, reading, available video), depth and guidance; no fixed ability labels. Respect existing supported enum and Arabic scope. Permanent settings save authenticated; temporary lesson overrides do not update defaults. Suggest preference change only after sufficient evidence; accept/reject/defer; no repeated nuisance. Separate applicable consent from preferences.

## Shared components and quality
Reuse existing components before creating logical equivalents: CourseCard, LectureRoadmap, KnowledgeStatus, AdaptiveRecommendation, PrerequisiteWarning, ContentRenderer, ActivityRenderer, QuestionRenderer, TutorPanel, SourceCitation, ProgressSummary, PreferenceControls, loading/empty/denied/error. Preserve live/demo separation; live mode cannot use local demo data or 6/4 mastery calculation. Keyboard controls and visible focus, screen-reader labels, accessible feedback/alternatives to visual interactions, reduced motion, readable contrast, responsive layout and RTL where supported. Avoid exposing raw model parameters or unsupported exam-score prediction.

## Frontend acceptance
See Implementation WP2/WP5/WP7/WP8/WP9. Browser tests must cover real live paths and denied states, preferences persistence, navigation overrides, activity execution, validated practice, remediation/resume, tutor poll/failure/exam block, no cross-student leaks, no demo fallback, and instructor regressions. Existing graph readability failure remains a deployment gate even though graph is not a student feature.

Original visual reference included in package: `learning_workspace_reference.webp`. Use it as layout inspiration; the detailed requirements above take precedence.
