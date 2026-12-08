# Hosted test deployment

A shared test copy of the platform, so the team can test without running Docker locally.
It is a test environment with demo data, not production.

| Part | Where | Notes |
| --- | --- | --- |
| Frontend | Vercel project `notch` (https://notcch.vercel.app), root directory `Notch-Demo/frontend` | Build-time env: `NEXT_PUBLIC_API_MODE=live`, `NOTCH_API_PROXY_TARGET=<backend URL>`. The browser calls `/api/v1/*` on the Vercel address and Next rewrites it to the backend. |
| Backend | One Railway service built from `deploy/railway/Dockerfile` (`railway.json`) | Runs migrations, then the API (gunicorn), both publication workers and, when `ENGINE_DATABASE_URL` is set, the engine. One volume at `/data` holds uploads. |
| Database | Neon, database `notch`, roles `notch_app` (owner, not BYPASSRLS) and `notch_engine` | Same schema, RLS, triggers and grants as local; built from the migrations. |

## Backend variables (Railway)

`DJANGO_SETTINGS_MODULE=config.settings.prod` (set in the image), `DJANGO_SECRET_KEY`,
`DJANGO_ALLOWED_HOSTS=<railway domain>,notcch.vercel.app`, `DJANGO_CSRF_TRUSTED_ORIGINS=https://notcch.vercel.app`,
`POSTGRES_HOST=<neon host>`, `POSTGRES_PORT=5432`, `POSTGRES_DB=notch`, `POSTGRES_USER=notch` (the app connects as `notch_app`),
`POSTGRES_PASSWORD`, `NOTCH_TENANT_ID=notch`, `MATERIAL_UPLOAD_DIR=/data/uploads`,
`ENGINE_DATABASE_URL=postgresql://notch_engine:<password>@<neon host>/notch?sslmode=require`,
`LLM_PROVIDER=gemini`, `GEMINI_API_KEY` (entered by the owner in Railway only).

Secrets live only in Railway and Vercel settings; never in the repository.

## Keeping the free database asleep

Neon's free plan gives each project 100 compute-hours and 5 GB of network transfer a month, and suspends
the database after five minutes without queries. The publication workers and the engine used to query
every five seconds, which kept the database awake all day and used the month's allowance in about a week
(the project is then refused until the next month). `deploy/railway/start.sh` therefore sets
`NOTCH_WAKE_FILE=/tmp/notch-wake` and `NOTCH_IDLE_AFTER_SECONDS=900`: after 15 minutes with no request
that changes data, no engine work and nothing pending, the workers only watch that file. Any POST/PUT/
PATCH/DELETE to the API touches it, and the engine touches it when it finishes work, so the workers
resume at once. Locally both settings are unset and the workers poll as before.

## Updating

New migrations apply automatically when the backend container starts. Demo data was created with the
same commands as local setup (`import_reference_course CET351`, `seed_demo`, `seed_demo_roadmap --sample-records`).
