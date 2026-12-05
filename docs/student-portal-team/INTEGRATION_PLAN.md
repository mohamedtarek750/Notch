# Integration plan

All three feature branches share the `integration/student-portal` publication checkpoint. Check out your tracking branch using the [team README](README.md). Open feature PRs against `integration/student-portal`. Include contract and fixture changes, migration ordering if applicable, and actual test results. Get review from affected workstream owners before integration. A merge or push beyond the authorized baseline publication requires authorization.

1. Person 1 carries the intelligence projection and episode/delivery contracts; Person 2 builds validated renderers against the fixture; Person 3 composes the existing workspace and starts the dedicated browser harness.
2. Propose contract changes with a minimal fixture diff, current/proposed status, compatible wire behavior and cross-owner review. Person 3 integrates routing, API types and workspace composition. Use an explicit migration queue and dependencies from [database ownership](DATABASE_OWNERSHIP.md).
3. Prove one real released objective, authorized explanation or activity, shared bank practice and adaptive next recommendation.
4. Add a durable episode, remediation and return, then authorize the live simulation and citation viewer independently.
5. Exercise the complete cross-portal scenario matrix and verify production gates.

| Scenario | Lead / dependencies | Final acceptance |
|---|---|---|
| Login, authorized workspace, practice, next recommendation | P3 / P1, P2 | Real login and Django grading, no simulated data, deterministic reason |
| Diagnosis, remediation and reassessment | P1 / P2, P3 | Approved episode-bound items, all three outcomes, bounded traversal, original objective restored |
| Interrupted learning and resume | P3 / P1, P2 | Reload/resume current release, active activity and episode; stale/revoked state safely unavailable |
| Two students receive suitable presentations | P2 / P1, P3 | Eligibility first, preference overrides temporary, no cross-student cache |
| Instructor publishes and student consumes | P1 / P2, P3 | Independent concept/material/question/activity gates and preserved history |
| Tutor and authorized source | P3 / P2 | Async objective-bound response, rights checked at open, stale/foreign source denied |
| Consent and exam restrictions | P3 / P1, P2 | Submit, dispatch/embedding, retry, delivery/consumption denial; no unauthorized provider invocation |
| Fresh installation and populated upgrade | P3 / P1, P2 | Verify migration order, grants, identities, releases, history, erasure and concurrency |
| Production frontend build | P3 / P2 | Configured Linux/container command and generated styles pass |
| Instructor and Knowledge Model regression | P3 / P1, P2 | Instructor material review, approval, bank and graph readability pass with real integration |

Read [baseline verification](BASELINE_VERIFICATION.md) for current results. No workstream can claim release readiness based on fixtures. Owner approval, Linux/container build, full real-browser feature scenarios and the unresolved academic policies remain release gates.
