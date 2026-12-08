#!/usr/bin/env bash
# Hosted test container: apply pending migrations, then run the API, the two publication workers and,
# when ENGINE_DATABASE_URL is set, the engine. If any process stops, the container stops and the
# platform restarts it.
set -euo pipefail
# Neon suspends an idle database; let the background workers go quiet when nobody uses the site so it
# can (apps/core/wake.py, engine/src/wake.ts). Requests and finished engine work wake them again.
export NOTCH_WAKE_FILE="${NOTCH_WAKE_FILE:-/tmp/notch-wake}"
export NOTCH_IDLE_AFTER_SECONDS="${NOTCH_IDLE_AFTER_SECONDS:-900}"
python manage.py migrate --noinput
# Teaching conversations are kept for their academic term only; a failure here must not stop the API.
python manage.py purge_teaching_sessions || echo "purge_teaching_sessions failed; continuing"
gunicorn config.wsgi --bind "0.0.0.0:${PORT:-8000}" --workers "${WEB_CONCURRENCY:-2}" --timeout 120 --access-logfile - &
python manage.py run_publication --kind graph &
python manage.py run_publication --kind bank &
if [ -n "${ENGINE_DATABASE_URL:-}" ]; then
  (cd engine && exec node --import tsx --import ./src/hooks/register.mjs src/main.ts) &
fi
wait -n
exit 1
