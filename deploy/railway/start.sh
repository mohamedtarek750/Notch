#!/usr/bin/env bash
# Hosted test container: apply pending migrations, then run the API, the two publication workers and,
# when ENGINE_DATABASE_URL is set, the engine. If any process stops, the container stops and the
# platform restarts it.
set -euo pipefail
python manage.py migrate --noinput
gunicorn config.wsgi --bind "0.0.0.0:${PORT:-8000}" --workers "${WEB_CONCURRENCY:-2}" --timeout 120 --access-logfile - &
python manage.py run_publication --kind graph &
python manage.py run_publication --kind bank &
if [ -n "${ENGINE_DATABASE_URL:-}" ]; then
  (cd engine && exec node --import tsx --import ./src/hooks/register.mjs src/main.ts) &
fi
wait -n
exit 1
