#!/bin/sh
# Executed only for a new PostgreSQL volume. Migrations use postgres; the API does not.
set -eu
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -v ON_ERROR_STOP=1 <<'SQL'
\getenv app_password POSTGRES_APP_PASSWORD
CREATE ROLE electro LOGIN PASSWORD :'app_password';
GRANT CONNECT ON DATABASE electro_dougaz TO electro;
GRANT USAGE ON SCHEMA public TO electro;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO electro;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO electro;
SQL
