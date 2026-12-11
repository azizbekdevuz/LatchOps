#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
\getenv app_password LATCHOPS_DB_PASSWORD
CREATE ROLE latchops LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE DATABASE latchops OWNER latchops;
REVOKE CONNECT ON DATABASE latchops FROM PUBLIC;
SQL
