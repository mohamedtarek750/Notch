\getenv bootstrap_user POSTGRES_USER
\getenv bootstrap_password POSTGRES_PASSWORD
SELECT format('CREATE ROLE %I LOGIN CREATEDB NOSUPERUSER NOBYPASSRLS PASSWORD %L', :'bootstrap_user' || '_app', :'bootstrap_password') \gexec
\getenv bootstrap_db POSTGRES_DB
SELECT format('ALTER DATABASE %I OWNER TO %I', :'bootstrap_db', :'bootstrap_user' || '_app') \gexec
