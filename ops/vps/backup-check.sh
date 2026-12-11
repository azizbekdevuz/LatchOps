#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
install -d -m 700 backups
archive="backups/latchops-$(date -u +%Y%m%dT%H%M%SZ).dump"
test ! -e "$archive"
sudo -n docker compose exec -T db pg_dump -U postgres -Fc latchops >"$archive"
restore="latchops_restore_$(openssl rand -hex 6)"
sudo -n docker compose exec -T db createdb -U postgres "$restore"
cleanup() { sudo -n docker compose exec -T db dropdb -U postgres "$restore"; }
trap cleanup EXIT
sudo -n docker compose exec -T db pg_restore -U postgres --exit-on-error -d "$restore" <"$archive"
count=$(sudo -n docker compose exec -T db psql -U postgres -d "$restore" -XAt \
    -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL')
test "$count" -ge 4
sha256sum "$archive"
printf 'Restored %s completed migrations into the disposable validation database.\n' "$count"
