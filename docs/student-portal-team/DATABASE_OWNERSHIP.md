# Database ownership and migrations

PostgreSQL 18. Pinned migrations `reference/tilwa/migrations/001–010` are applied by `apps/core/migrations/0001_reference_schema.py`. `apps/reference/models.py` provides unmanaged mappings for authoritative `records`, `course_access`, `material_versions`, `evidence_chunks`, KM and exam-session data. Reuse tenant RLS and guarded `RecordRepository`. Worker access is restricted through `db/sql/engine-grants.sql` and the P0 own-claim consent guard. Django application roles remain non-superuser and non-BYPASSRLS.

| Existing persistence | Proposed owner and limit |
|---|---|
| `nb_learner`, `nb_consent_record`, `nb_preference` | Accounts authority. Person 3 owns integration. Temporary choices do not overwrite defaults. |
| `nb_learning_session`, `nb_delivery`, `nb_interaction_event`, `nb_mastery_snapshot`, `nb_routing_decision` with steps/recommendations | Learning authority. Person 1 extends diagnosis/remediation with episode-bound deliveries and release context. Existing sessions and events do not capture a durable episode. |
| `nb_engine_job`, `nb_scope_miss_counter` | Shared job/retention and aggregate counts. Person 3 coordinates. No tutor memory and no extending prompt retention. |
| Released graph, bank records and `nb_concept_evaluation`, `nb_concept_history`, `nb_publication_work` | Existing academic owners. Independent background graph/bank publication and immutable history stay intact. |
| Explanation alternatives, activity revisions/instances and presentation-effectiveness summaries | Durable versions and instances are missing. Person 2 proposes minimal owned storage or derived queries. Effectiveness should derive from permitted later outcomes. No new raw answer, duration or prompt logging. |
| Student source grants | Existing material rights are authoritative. Person 3 proposes a read capability first. Historical reference IDs do not themselves confer access. |

Observed Django heads: accounts `0006_loginfailureguard_auditevent_policy_and_more`, core `0001_reference_schema`, jobs `0003_tutor_consent_guard`, knowledge `0003_publication_work`, learning `0014_scope_miss_reason`, staff `0003_auto_approval_threshold`. Preparation adds no migration.

Person 3 sequences migrations in integration, with Person 1 and 2 reviewing learning-owned changes. Review table/column ownership, null or backfill behavior, historic releases, audit, erasure, constraints, permissions and rollback before generating migrations. If parallel branches produce two heads, sequence unapplied branches or review an explicit merge migration for independent operations. Do not edit applied migrations. Rehearse on PostgreSQL 18 with an empty cluster and a populated synthetic pre-change copy, test concurrent/duplicate execution and grants, and compare identity and history counts. Roll back code independently when compatible. Destructive rollback requires separate approval.
