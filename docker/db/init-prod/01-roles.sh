#!/bin/sh
# Roles y base de producción, con contraseñas del entorno (nunca las de desarrollo). Postgres lo
# corre una sola vez, al crear el volumen. Las contraseñas pasan como variables de psql (:'...'),
# así que se citan bien aunque tengan comillas.
set -eu
: "${SC_OWNER_PASSWORD:?falta SC_OWNER_PASSWORD}"
: "${SC_APP_PASSWORD:?falta SC_APP_PASSWORD}"
: "${SC_ADMIN_PASSWORD:?falta SC_ADMIN_PASSWORD}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v owner_pw="$SC_OWNER_PASSWORD" -v app_pw="$SC_APP_PASSWORD" -v admin_pw="$SC_ADMIN_PASSWORD" <<'SQL'
CREATE ROLE sc_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE sc_app LOGIN NOBYPASSRLS PASSWORD :'app_pw';
CREATE ROLE sc_admin LOGIN BYPASSRLS PASSWORD :'admin_pw';
CREATE DATABASE sistema_comercial OWNER sc_owner;
\connect sistema_comercial
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO sc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO sc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE sc_owner IN SCHEMA public GRANT ALL ON TABLES TO sc_admin;
SQL
