-- Engine login role `notch_engine` (D10, docs/backend/engine-jobs.md). Cluster-wide: run once per
-- Postgres cluster as the bootstrap superuser, with the password in NOTCH_ENGINE_DB_PASSWORD:
--   docker compose -p notch exec -T -e NOTCH_ENGINE_DB_PASSWORD db \
--     sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres' < db/sql/engine-role.sql
-- Table grants are per database and applied by the apps/jobs migration from engine-grants.sql.
\getenv engine_password NOTCH_ENGINE_DB_PASSWORD
\if :{?engine_password}
SELECT format('CREATE ROLE notch_engine LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD %L',
              :'engine_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'notch_engine') \gexec
\else
DO $$ BEGIN RAISE EXCEPTION 'NOTCH_ENGINE_DB_PASSWORD is not set'; END $$;
\endif
