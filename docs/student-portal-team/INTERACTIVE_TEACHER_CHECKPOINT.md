# Interactive teacher development checkpoint

This is a development checkpoint, not a production release. Real Gemini academic processing, authenticated teaching, and end-to-end adaptive learning remain outstanding. No hosted migrations or deployment are authorized by this handover.

## Documentation index

- [Implementation, contracts, canvas and governance](LIVE_INTERACTIVE_TEACHING_HANDOVER.md): lifecycle, endpoint table, strategies, safe renderer primitives and academic boundaries.
- [Controlled execution](CONTROLLED_GEMINI_VERIFICATION.md): staged instructor review, request ledger, academic and teaching queue separation, local material counts.
- This file: current configuration, publication scope, startup and remaining verification. Earlier verification counts in the linked handover are historical, not current results.

## Responsibilities and boundaries

`apps/learning/teaching.py` owns authorization, learner ownership, durable state, action handling and existing tutor-job submission. `teaching_canvas.py` independently validates structured outputs. Engine `src/teaching-canvas.ts` validates model data; the existing reference provider and retrieval path generate it. Frontend `live-teacher.tsx`, `teaching-primitives.tsx` and `services/teaching-canvas.ts` render developer-owned bounded primitives and deterministic shared-variable updates. No AI code is executed.

Personal presentation preferences remain separate from adaptive teaching strategy. Informal answers and controls do not write mastery or formal evidence. The existing Question Bank, formal assessment and Knowledge Tracing pathways remain authoritative. Instructor approval, current release, consent, enrollment, source rights and citation authorization remain required.

Learning migrations 0018, 0019 and 0020 define teaching persistence and continuity fields. Apply only through an authorized migration procedure. Existing isolated PostgreSQL on port 5548 must be reused; do not initialize or restart a cluster as part of this checkpoint. Previous setup proposals in the historical handover are superseded by the existing local environment.

## Windows startup and configuration

Run commands in the existing configured terminals, with the existing local credential loader and virtual environment. Never paste secrets into documentation or command output. Backend variables include `DJANGO_SETTINGS_MODULE`, `DJANGO_CSRF_TRUSTED_ORIGINS`, `DJANGO_ALLOWED_HOSTS`, `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `NOTCH_TENANT_ID`, `CONSENT_VERSION`, `MATERIAL_UPLOAD_DIR`, `MAX_UPLOAD_BYTES`, and `NOTCH_REQUIRE_MATERIAL_REVIEW`. Consult current base settings for database role derivation; credentials must match the established application role.

```powershell
Set-Location 'C:\Users\user\.codex\worktrees\interactive-teacher\Notch'
$env:DJANGO_CSRF_TRUSTED_ORIGINS='http://127.0.0.1:3008'
.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8001 --noreload
```

In the existing frontend terminal:

```powershell
Set-Location 'C:\Users\user\.codex\worktrees\interactive-teacher\Notch\Notch-Demo\frontend'
$env:NEXT_PUBLIC_API_MODE='live'
$env:NOTCH_API_PROXY_TARGET='http://127.0.0.1:8001'
Remove-Item Env:NEXT_PUBLIC_STUDENT_HOME_PREVIEW -ErrorAction SilentlyContinue
Remove-Item Env:NEXT_PUBLIC_INTERACTIVE_TEACHER_PREVIEW -ErrorAction SilentlyContinue
npm run dev -- --hostname 127.0.0.1 --port 3008
```

These are manual instructions; no services were restarted for publication. Keep the automatic worker stopped. Provider configuration uses the existing encrypted local key loader. Variable names and controlled invocation are documented in the controlled-execution handover and provider source; never commit keys, ledgers or academic uploads.

## Authentication troubleshooting

The frontend generic login message is not a diagnosis. Inspect the actual HTTP response and Django log. A 403 `csrf_failed` requires a valid CSRF cookie/header and the frontend origin in the running Django process. Base settings now parse trusted origins from the environment; production continues to require secure cookies. Do not disable CSRF. A browser navigation to a 204 endpoint may report an aborted navigation even when the request succeeded. A stale loaded page does not establish service availability. Live API mode and proxy settings require a frontend restart to update the browser bundle.

## Verification and release holds

Unit and schema tests exercise deterministic behavior and stubbed providers, not real AI. Browser preview fixtures are scripted. Current test outcomes are recorded in the publication report. Database-backed login, authorized material processing, live model response quality, session resume after fresh authentication, and formal assessment evidence must still be verified against the isolated environment. The owner approved retention for the academic term (see the live handover) and production rollout on 2026-12-07.

Local fixtures, uploads, logs, credentials, build caches and handoff artifacts are excluded and preserved. The unrelated `notch-student-portal-prototype/` directory is intentionally untracked and untouched. Historical handovers are retained to preserve decisions rather than deleted as duplicates.

## Publication regression results

- Backend/configuration: 32 tests passed (`config/tests/test_csrf_settings.py`, teaching contracts and job schema tests).
- Django system check: passed. Migration autodetector: no changes; database migration history unavailable because this shell does not load the established local database environment. No migrations applied.
- Login CSRF database test: setup blocked by database connection timeout; not a passed authentication journey.
- Frontend unit tests: 152 passed. Frontend typecheck: passed after authorized sandbox write access.
- Engine unit tests: 34 passed, stubbed providers only. Engine strict typecheck passed with ESNext/bundler resolution matching its tsx loading conventions; no engine tsconfig exists. Reference/tilwa typecheck passed using its existing tsconfig.
- Initial build failed on sandbox writes. Isolated `.next-publication` build used for the retry; retry passed: all 98 static pages generated and build exited successfully. The automatic build-only tsconfig additions were removed afterward.
- No service restart, academic upload, browser journey or real provider request performed for this publication.

Engine configuration names: `ENGINE_DATABASE_URL`, `LLM_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_QUESTION_MODEL`, `GEMINI_EMBEDDING_MODEL`, `NOTCH_GEMINI_SINGLE_ATTEMPT`, `NOTCH_CONTROLLED_BUDGET_FILE`, `NOTCH_CONTROLLED_STAGE`. Controlled request limits count attempts; spending ceilings still require manual usage review between single-step invocations. They are not automatic dollar enforcement.
