# Interaction event contract

Table `nb_interaction_event` (see `data-model.md`). Payload whitelist: [schemas/event-payload.schema.json](schemas/event-payload.schema.json) (JSON Schema 2020-12). Validation runs in the API layer **and** as a database CHECK on the allowed top-level keys.

## Columns written by the API

| Column | Rule |
|---|---|
| `event_id` | server-generated UUID |
| `learner_id` | resolved from the session; never taken from the request |
| `course_id`, `session_id` | from path / open learning session |
| `event_type` | `answer_submitted`, `hint_requested`, `resource_opened`, `review_rated`, `diagnosis_outcome`, `prerequisite_warning`, `explanation_shown` (D43), `teaching_checkpoint`, `lab_interaction`, `preference_changed` (Learning Studio Phase 8; written only while `STUDIO_EVENTS=on`, which waits for the B9 privacy review) |
| `occurred_at` | client time, must be within ±24 h of server time else the server substitutes `received_at` and sets `payload`-external flag `clock_skewed=true` |
| `received_at` | server UTC |
| `schema_version` | `"1.0"` |
| `client_sequence` | per-learner monotonic integer; idempotency key; gaps allowed, reuse with different content is a conflict |
| `delivery_id` | real indexed column, filled from the validated `payload.delivery_id` for `answer_submitted` and `hint_requested` (null otherwise). The service joins events to `nb_delivery` on it to supply `assisted` and `family_id` to the domain |
| `item_id`, `objective_id` | from the delivery; null for `resource_opened` without an objective |
| `is_correct` | boolean for `answer_submitted` (false when `unknown`); null for all other types |
| `payload` | validated against the schema; stored as jsonb |

## Hard rules (tested)

1. No column or payload key carries typed answer text, explanation text, elapsed time, display name or email.
2. The table is append-only: a trigger rejects `UPDATE` and `DELETE` for the application role. Only the privileged function `nb_erase_learner(learner_id)` (student-initiated "delete my data", D14 `delete` path) may remove rows, and it writes an `nb_audit_event`.
3. No event is written without an active `nb_consent_record` for that learner and course (`409 consent_required`).
4. Mastery is recomputed from events plus the delivery's difficulty; the stored `nb_mastery_snapshot.based_on_event_id` points at the last event used.
5. Export (JSONL) emits `event_id, schema_version, event_type, learner_id, course_id, session_id, client_sequence, occurred_at, received_at, item_id, objective_id, is_correct, payload`. Nothing else.
6. Withdrawal (D14 `delink`): `nb_learner.account_id` is set to null and the `nb_account ↔ learner_id` mapping is destroyed; events remain.

## Withdrawal policies (D14a)

A student withdraws with `POST /consent {action: withdraw}`. In every policy the `nb_consent_record` becomes `withdrawn` (`withdrawn_at` set) and from that moment no new learning event is accepted (`409 consent_required`). The consent record itself is always kept as proof. The setting is `WITHDRAWAL_POLICY`; default `delink`; an unknown value is a startup configuration error.

| Policy | `nb_learner.account_id` | Events, mastery snapshots, routing decisions, reviews, deliveries, diagnoses, sessions, exam plans, mock/post-test results, survey | Notes |
|---|---|---|---|
| `delink` (default) | set to NULL; the account-to-learner mapping is destroyed | kept | research data stays but can no longer be traced to a person |
| `retain` | kept | kept | consent withdrawn only; the only policy where the link survives; for protocols that require retention |
| `delete` | set to NULL, `status='erased'` | all removed through `nb_erase_learner(learner_id)` (same function as `DELETE /me/data`), audited | the learner row stays as a tombstone so the consent proof keeps a key |

Rules: `nb_preference` is account-level, not learning data, and is untouched by every policy. The audit record written for a withdrawal or erase contains no personal data. T-03 implements the withdrawal dispatch and an `erase_learner` hook interface; T-06 registers the real `nb_erase_learner` and the tables it clears. Until the hook is registered, `delete` fails loudly with a configuration error (tested with a fake hook); `delink` and `retain` are fully active from T-03.

## Consent timestamps and audit (D26)

To keep `delink` irreversible, nothing that remains account-keyed may be joinable to a learner by time:
- `nb_consent_record.consented_at` and `withdrawn_at` are stored truncated to the UTC day (00:00:00 UTC).
- Audit rows for consent accept and withdraw have `actor` NULL and an `occurred_at` truncated to the UTC day. They record course id and policy only.
- A test must prove that after a delink no query over `nb_audit_event`, `nb_account` and `nb_consent_record` returns the (account, learner) pair.
- T-06 and T-10 must also check the same for login audit time versus `nb_interaction_event.received_at`: login audit rows carry no learner or course, and the privacy reviewer tries the join.
