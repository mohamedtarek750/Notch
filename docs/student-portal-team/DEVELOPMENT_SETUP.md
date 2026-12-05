# Isolated development and integration setup

Use Git, Docker with PostgreSQL 18 or a disposable native PostgreSQL 18 instance, Python 3.14, Node 24 and npm. The frontend CI currently selects Node 22. Use Node 24 for the engine. Commands below use Bash. Run from the worktree root unless noted. A unique suffix and distinct ports are needed per developer on one host.

```bash
python -m venv .venv
source .venv/bin/activate     # Windows PowerShell uses .venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
npm --prefix engine ci
npm --prefix Notch-Demo/frontend ci
(cd Notch-Demo/frontend && npx playwright install chromium)
```

## Start one dedicated cluster

Use a new container name and choose a free port. The repository Compose file fixes a container name and volume name. A Compose project name alone does not isolate them. This local PostgreSQL command uses the same image without those singleton names.

```bash
set -euo pipefail
slot=p1                                         # p2/p3 in the other worktrees
export POSTGRES_DB="notch_student_team_${slot}"
export POSTGRES_USER=notch_team
export POSTGRES_HOST=127.0.0.1
export POSTGRES_PORT=55971                       # 55972/55973 for p2/p3
export POSTGRES_PASSWORD="$(python -c 'import secrets; print(secrets.token_hex(24))')"
export NOTCH_ENGINE_DB_PASSWORD="$(python -c 'import secrets; print(secrets.token_hex(24))')"
export DJANGO_SETTINGS_MODULE=config.settings.dev
export DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1
export NOTCH_TENANT_ID=notch CONSENT_VERSION=2026-11 LLM_PROVIDER=fake
export NOTCH_TEAM_PORT_OFFSET=10                 # 20/30 for p2/p3
unset GEMINI_API_KEY OPENAI_API_KEY
db_container="notch-student-db-${slot}"
docker run --detach --name "$db_container" --publish "127.0.0.1:$POSTGRES_PORT:5432" \
  -e POSTGRES_DB -e POSTGRES_USER -e POSTGRES_PASSWORD postgres:18
until docker exec "$db_container" pg_isready -h 127.0.0.1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"; do sleep 1; done
docker port "$db_container" 5432
docker exec -i "$db_container" psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres < db/sql/init-role.sql
docker exec -i -e NOTCH_ENGINE_DB_PASSWORD "$db_container" \
  psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres < db/sql/engine-role.sql
docker exec "$db_container" psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres \
  -c "COMMENT ON DATABASE \"$POSTGRES_DB\" IS 'notch-student-team-disposable-v1'"
python manage.py migrate --noinput
python manage.py check
```

Keep generated credentials in your shell or a private local environment file. The published PostgreSQL port must bind to loopback. Verify the container name and returned port before migration or testing. Do not use a shared, development, staging or production database. If restarting an existing personal container, keep the original local environment values. Stop the container with `docker stop "$db_container"`. Preserve its data for repeatable checks.

## Start services and provision test accounts

- Run `python manage.py runserver 127.0.0.1:8020 --noreload` for Django, `NEXT_PUBLIC_API_MODE=live npm --prefix Notch-Demo/frontend run dev -- --hostname 127.0.0.1 --port 3021` for Next, and `PROXY_PORT=3020 PROXY_WEB_PORT=3021 PROXY_API_PORT=8020 node Notch-Demo/frontend/tests/live/proxy.mjs` for same-site browser/CSRF. Use the assigned port offset when sharing a host. Windows can use `--webpack` for the Next dev process. Its CSS needs a separately compiled Tailwind stylesheet in a scratch copy to validate styling.
- For browser scenarios, prefer the guarded command below. It gates fixture seeding on a loopback host, dedicated database name and actual database marker. It uses the existing seed for a provisioned student/instructor/advisor, active consent, academic graph and bank. Account IDs are in `Notch-Demo/frontend/tests/live/seed_django.py`; browser tests use the existing synthetic authentication. For manual QA provision with the existing `seed_demo` command and use the application consent path. Never grant live source rights or seed fictional academic records into shared infrastructure.
- To start the restricted real worker with the deterministic provider, keep the same shell, verify the isolated target, set `ENGINE_DATABASE_URL="postgresql://notch_engine:${NOTCH_ENGINE_DB_PASSWORD}@127.0.0.1:${POSTGRES_PORT}/${POSTGRES_DB}"` without printing it, export it and run `npm --prefix engine start`. Keep `LLM_PROVIDER=fake` and both provider keys unset. Engine tests launch this same worker in one-shot mode. The browser harness does not automatically launch a worker.
- For independent publication QA use separate terminals on the same isolated DB and run `python manage.py run_publication --kind graph` and `python manage.py run_publication --kind bank`.

```bash
python -m pytest -q tests/test_student_portal_fixture.py apps/learning/tests apps/knowledge/tests/test_auto.py apps/jobs/tests/test_engine_kinds.py
npm --prefix engine test
cd Notch-Demo/frontend
npm run typecheck
npm test
npx playwright test --config playwright.student-team.config.ts
npm run build
```

Run the configured production build on Linux or in the repository container. Windows Turbopack rejects absolute React aliases. Webpack can compile but omits utilities loaded by the Turbopack Tailwind transform. The fallback does not certify a styled release. If the worker suite skips, check the dedicated engine role and `engine/node_modules`. If a browser port is occupied, change the offset rather than reuse another test server. `NOTCH_PYTHON` may select your virtual-environment interpreter; invoke the browser runner from the frontend directory.
