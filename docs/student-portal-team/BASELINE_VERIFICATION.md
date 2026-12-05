# Preparation baseline verification

The preparation started from local `main` at P0 `19061fac827a85fc4fcb6a6974a62e811cf92b63`. It checkpointed the prior portal increment in `c2e84c6` and the team contracts and harness in `d8e40cc`. The publication check fetched `origin/main` at `44133e3812cd36b51612aca8e8c22228169a14e1` and merged it without conflicts into `integration/student-portal` at `10825bfe814b5205af4018743b7b45a8f9874b05`. The upstream diff adds the landing page and root lockfile. It changes no instructor, Knowledge Model, question-bank, security, or database files. The upstream instructor and backend branch tips checked are ancestors of the merged tree. The two historical onboarding-only commits target the older demo path and were not incorporated. Local `main` and unrelated untracked files were preserved.

## Publication checks after the merge

- **130 backend tests passed** on the verified loopback PostgreSQL 18 cluster, with the restricted worker and deterministic provider. Used the same test selection below.
- Frontend typecheck passed and **88 unit tests passed**. **Six Chromium checks passed** for the merged landing entry and five Student Portal flows in live mode with intercepted APIs. Both `/` and the `/landing` redirect reached the existing sign-in flow. The Windows dev harness used Webpack and a precompiled scratch stylesheet.
- The configured Windows production build still failed on the React and React DOM drive-letter aliases. The Webpack fallback completed with **75 static pages**, and its generated CSS still contains an unprocessed Tailwind directive. The Linux/container build and populated upgrade remain unverified. The four graph smoke failures below are separate from the passing label-readability check and remain release verification items.
- Confirmed the six original specifications, the three pending approved amendments, all three individual prompts, ownership and migration guidance, fixture and contract files, setup and acceptance criteria. Reviewed the outgoing path list and secret patterns. Test identities are synthetic and the connection command uses shell placeholders. No sensitive files or unrelated untracked artifacts are in the outgoing commits.

## Preparation checks before the merge

| Verification | Actual result |
|---|---|
| Fresh migrate | Passed on the new dedicated `notch_student_team_verify` database on PostgreSQL 18 at loopback port 55971. The disposable cluster's filesystem identity was checked before use. |
| Backend fixture, learning, publication and worker regression | **130 passed.** Ran `python -m pytest -q tests/test_student_portal_fixture.py apps/learning/tests/test_learning_page.py apps/learning/tests/test_d43_events.py apps/learning/domain/tests apps/knowledge/tests/test_auto.py apps/jobs/tests/test_engine_kinds.py`. The real TS worker used a source-identical scratch checkout with `LLM_PROVIDER=fake` and the restricted engine role. |
| TypeScript and frontend unit suite | `npm run typecheck` passed. `npm test` **88 passed**, including the graph label unit regression. |
| Guarded browser harness | `npx playwright test --config playwright.student-team.config.ts` **5 passed** against real Django and isolated PostgreSQL. This covered login, server grading, role separation, live instructor settings and review navigation. Ran on Windows with Webpack dev and a precompiled Tailwind stylesheet in the scratch copy. The guarded config rejected an invalid database name before launch. The database server was stopped after tests. |
| Intercepted Chromium workspace and rendered graph | **12 passed, 4 failed** in `live-course.spec.ts` and `live-graph.spec.ts` with Webpack dev and a scratch-compiled stylesheet. All 5 workspace cases and the 19-concept 12 px readability case passed. The failures below remain open. |
| Windows configured production build | `npm run build` **failed** with the known Turbopack drive-letter React and React DOM alias resolution failure. The preparation leaves production configuration untouched. Webpack CSS processing limitations remain. |
| Linux/container production and populated upgrade | Unverified in this environment. Docker was unavailable. No schema migration was added by preparation. Run the configured container build and the full populated acceptance matrix before release. |

Browser smoke uses real accounts and academic records seeded in an isolated database. The versioned planning fixture is separate. It represents future diagnosis outcomes, permission-aware sources and activity eligibility; those behaviors remain pending. No live AI provider calls or shared database writes occurred. The Windows dev server emitted known Next navigation/metadata diagnostics during successful tests.

### Broader instructor graph smoke failures

The following failures occurred with unchanged instructor graph code and tests. Report these separately from the passing readability check. The run does not establish whether each failure reproduces on the canonical Linux build.

- Keyboard list navigation reached the table, but the expected phrase “is a prerequisite for” was absent. The displayed relation was “Prerequisite.”
- Published graph test expected three graph nodes and received seven. Its later search and RTL assertions were not reached.
- The 225-node graph rendered in 1,862 ms and then timed out waiting for the exact “Concept 0” node text selector. The interaction latency gate was not reached.
- Theme test timed out waiting for the React Flow controls button before comparing its background and minimap styles.
