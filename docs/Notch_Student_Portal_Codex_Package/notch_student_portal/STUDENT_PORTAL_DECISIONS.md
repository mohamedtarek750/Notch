# Notch — Decision Register
4 December 2026 • Source reconciliation and implementation authority

Statuses: **Confirmed** = explicit selection/recovered decision; **Existing policy** = audit reproduces architecture ruling, not proof of current implementation; **Proposal** = consolidated implementation detail; **Open** = unresolved or missing wording. User's latest explicit product choice supersedes older brainstorming, but security/privacy/instructor contracts must not be silently relaxed. If a proposed feature conflicts with an existing policy, retain policy and report the conflict.

## Source key
- S1: Brilliant Website Overview.pdf (36 pp), activity families pp 7–9, hybrid templates/generation/approval/selection discussions later in export.
- S2: Organize Architecture Decisions.pdf (9 pp), event-based adaptation and selective transparency pp 4–7.
- S3: Organize Architecture Decisions2.pdf (49 pp), preference decisions pp 2–27; many research-area replies later lack option text.
- S4: Combined Detection Strategy.pdf (12 pp), frozen decisions pp 5–9.
- S5: Explanation Storage Decision.pdf (5 pp), hybrid storage and no fixed BKT p 1; tutor and workspace p 2–3.
- S6: Freeze Stage 0 Audit.pdf (100 pp), architecture decisions pp 57–70, data model pp 70–75, audit findings later pages.
- S7: Update P0 Approval Logic.pdf (5 pp), independent approvals pp 1–3 and student scope pp 3–4.
- S8: Adaptive Bilingual Learning Platform Detailed User Journeys, Techniques, and Keep Change Drop.pdf (21 pp), original journey baseline.
- S9: important notes.pdf (3 pp), critique p 1.
- S10: Current project discussion, stages 1–9 and later shared handover summary; not an independently verified repository artifact.

## Confirmed product direction
| ID | Decision | Source |
|---|---|---|
| P01 | Three-region lecture experience, hybrid guided navigation, no complex student KM graph/whiteboard | S4/S5/S10 |
| P02 | Advisory prerequisite warning and override; combined concept/sub-concept learning | S4 pp 5–6 |
| P03 | Proactive + reactive gap detection; high-confidence significant suspected gap → diagnostic, low confidence → monitor, minor → support, confirmed → remediate, resolved → return | S4 pp 6–7 |
| P04 | External prerequisites relevant to current course chain | S4 p 6 |
| P05 | Knowledge-priority hybrid personalization; eligibility before ranking | S3 pp 2–17 |
| P06 | Explicit + observed preferences; initial signup choices; editable; temporary choices separate | S3 pp 5–14 |
| P07 | Permanent preference changes require student confirmation; global + concept-specific preferences | S3 pp 11–22 |
| P08 | Hybrid onboarding, initial preferences + initial knowledge evidence + evolving behavior | S3 pp 23–27 |
| P09 | Platform templates + instructor customization + structured AI content; future visual builder | S1 |
| P10 | Hybrid activity approval; mandatory validation precedes confidence | S1 |
| P11 | Hybrid generation; prepare ahead and generate on demand | S1 |
| P12 | Hybrid selection, guided student choice, event-based adaptation | S1/S2 pp 4–5 |
| P13 | Selective transparency for significant adaptations | S2 pp 6–7 |
| P14 | Hybrid explanation storage (latest + selected alternatives/history + audit versions subject to policy) | S5 p 1 |
| P15 | Compare tracing models; BKT not final | S5 p 1 |
| P16 | Tutor automatic/manual style direction; context follows learning | S5 pp 2–3 |
| P17 | Practice and exam-style banks, lectures and reference materials | S4/S10 |
| P18 | English technical names; Arabic practice when selected, no translated concept entities | S10 earlier project question-bank discussion; reconcile old S8 scope |
| P19 | Concept confidence threshold, independent evidence and material approvals | S7 pp 1–3 |
| P20 | No dedicated instructor tutor monitoring page; dashboard attention | S4 p 7/S6 D43–44 |

## Existing architecture policies to preserve
| ID | Rule |
|---|---|
| D1–5 | Django/PostgreSQL record authority, pinned Tilwa, TS internal engine, session auth/CSRF, tenant/RLS |
| D9 | Pseudonymous, consent-gated append-only numeric/enum events; no duration or selected-answer text in standard events |
| D10/12 | Shared job infrastructure; layered shared DB, unmanaged reference mappings; original migrations 001–010 preserved |
| D13 | Stateless v1 tutor, no tutor_memory read/write; permitted course evidence/current mastery; D43 adds style/objective |
| D14 | Default delink and retain events on withdrawal; configurable delete/retain alternatives per policy |
| D15 | SIS adapter deferred |
| D16 | Protected exam tutor block (423) |
| D17 | PostgreSQL 18 local/CI; D1 says 16, reconcile configuration |
| D18 | Choice, transfer, critique option/step selection only; open answers, assignments, portfolio, career target, instructor open-answer scoring deferred |
| D19 | Mock exams, interventions/overrides/announcements, settings, preferences, enrollment, course-end post-test/survey/export/erase included; assignments/feedback, portfolio, tutor memory excluded |
| D20 | Erasure only privileged audited nb_erase_learner pathway |
| D21 | Purge tutor_answer jobs with question text 24h after completion |
| D22 | Mastery filters assisted and retains first independent attempt per family; learningGain drops assisted/non-boolean but does not family-dedup |
| D23 | Guarded RecordRepository writes; preserve reference constraints |
| D25 | Staff-only account provisioning, first-access preferences rather than public signup |
| D35/36 | Narrow audited page review and explicit publish/model/display rights; concept confidence independent |
| D40 | Tutor always async 202/poll, UUID Idempotency-Key |
| D43 | See exact defaults below; published part_of links define sub-concepts; remediation depth 2; original target visible |
| D44 | Diagnosis endpoints and nb_diagnosis_episode deferred historically; link to warning flow; new EvidenceBand vs old Band; analogy/real_world distinct; refusal reason counters |
| D45 | Staff PDF source review gate can_review; do not reuse staff endpoint as student resource viewer |

### D43 exact existing defaults (S6 p 67)
Confidence derived from n_evidence, not native tracer confidence: 0 not_assessed; 1–2 insufficient_evidence; 3+ and secure mastered; otherwise developing. Warning significant if p_mastery < 0.5 and n_evidence >= 3; low_confidence if n_evidence < 3 (never block); minor if 0.5 <= p_mastery < 0.7. Preserve existing precedence and secure criterion from code; central config. Remediation depth two prerequisite levels. These defaults supersede illustrative thresholds used in our prototypes until formally changed. D43 events: prerequisite_warning (target_objective_id, prerequisite_objective_id, warning_level, p_mastery, n_evidence, decision shown/diagnostic_started/overridden); explanation_shown (objective_id, style, locale, regenerated); answer_submitted optional p_predicted before answer. Derive explanation effectiveness from subsequent attempts, never store a simple helped flag.

## Consolidated implementation proposals
- Six logical Student Model views; model-independent tracer interface; deterministic adaptive router; reason-coded decisions, version-aware session resume and fallback.
- Three levels of practice, standalone review, inconclusive diagnostic outcome, bounded episode lifecycle; do not hard-code item counts.
- Two-tab right panel (AI Tutor and Academic Support), shared renderer registry, structured content schema, versioned instances, validated student-facing source viewer.
- Initial interactive simulation in core demo; no arbitrary generated executable code. Initial deterministic ranking; effectiveness evaluation from permitted outcomes.
- Dashboard/course/progress/settings wireframes, responsive drawers, accessibility, additive migrations and work packages. Use existing branding rather than enforce proposed colors.
- Broader activity context/tutor-requested actions require explicit privacy/API compatibility; no persistent tutor memory.

## Open items and blockers
| ID | Issue | Required handling |
|---|---|---|
| O1 | AI content adaptation option C and explanation regeneration D exact wording missing | Recover originals if available; otherwise use labeled proposed rules, do not claim frozen |
| O2 | Research Area 3 options through decision 31 missing corresponding response text | Do not infer option semantics; research owner resolves |
| O3 | Final KT model, benchmark data, calibration and mastery interpretation | Retain existing baseline; evaluate before switch |
| O4 | Diagnostic length, stopping rules, content ranking weights, generation triggers/retention | Inspect current contracts; configurable proposals, validate before production |
| O5 | Arabic practice translation workflow and tutor language boundary | Preserve English IDs; no expanded bilingual policy without approval |
| O6 | Graph release vs published source text, model/display rights | Reverify latest P0 decision and enforcement; fail closed for unresolved boundary |
| O7 | Material auto-publication divergence, graph labels/browser failures, scheduled purge/export | Reverify current checkout; deployment hold until resolved |
| O8 | Physical schema, exact APIs, current implementation/commit | WP0 targeted mapping; no destructive changes |
| O9 | Activity-generated scored evidence, context extension, new event fields | Explicit evidence/privacy policy before enabling |
| O10 | Initial assessment mandatory/optional, branding, exact page priority | Defaults proposed; no need to block compatible work |

The latest shared handover reports targeted P0-1 persistent review, P0-2 scoring failures and P0-3 worker consent tests passed in isolation. It also reports deployment remains on hold pending broader browser failures and graph-label regression. This is reported status, not a fresh code/test result. Do not confuse these audit P0 labels with product priorities. No original repository or complete missing chat responses were available in this consolidation.
