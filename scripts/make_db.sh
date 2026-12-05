#!/bin/sh
set -eu
case "${1:-}" in ''|*[!a-zA-Z0-9_]*|[0-9]*) echo 'Invalid database name' >&2; exit 2;; esac
repo_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
exists=$(printf "%s\n" "SELECT 1 FROM pg_database WHERE datname = :'dbname';" | docker compose --project-directory "$repo_root" -p notch exec -T db sh -c 'psql -U "$POSTGRES_USER" -d postgres -At -v dbname="$1"' sh "$1")
if [ "$exists" = 1 ]; then exit 0; fi
docker compose --project-directory "$repo_root" -p notch exec -T db sh -c 'createdb -U "$POSTGRES_USER" -O "${POSTGRES_USER}_app" "$1"' sh "$1"
