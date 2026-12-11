#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
test -f source.tar.gz
test ! -e source
mkdir source
tar -xzf source.tar.gz -C source
for file in compose.yml init-db.sh nginx-http.conf nginx-https.conf; do
    install -m 600 "source/ops/vps/$file" "$file"
done
# PostgreSQL's entrypoint reads the script as its unprivileged database user.
chmod 644 init-db.sh
test ! -e .env
password() { openssl rand -hex 32; }
app_password=$(password)
printf 'POSTGRES_USER=postgres\nPOSTGRES_PASSWORD=%s\nLATCHOPS_DB_PASSWORD=%s\n' "$(password)" "$app_password" >db.env
printf 'DATABASE_URL=postgresql://latchops:%s@db:5432/latchops\nAUTH_SECRET=%s\nLATCHOPS_TOKEN_PEPPER=%s\n' \
    "$app_password" "$(password)" "$(password)" >web.env
printf 'AUTH_SECRET=%s\nREVIEW_ACTORS=%s\n' "$(password)" \
    "$(printf '[{"id":"review-requester","name":"Review Requester","role":"requester","token":"%s"},{"id":"review-approver","name":"Review Approver","role":"approver","token":"%s"}]' "$(password)" "$(password)")" >review.env
unset app_password
release=$(sha256sum source.tar.gz | cut -c1-16)
sudo -n docker pull node:24-bookworm-slim
sudo -n docker pull postgres:17-bookworm
node_ref=$(sudo -n docker image inspect --format '{{index .RepoDigests 0}}' node:24-bookworm-slim)
db_ref=$(sudo -n docker image inspect --format '{{index .RepoDigests 0}}' postgres:17-bookworm)
printf 'LATCHOPS_IMAGE=latchops-web:%s\nLATCHOPS_POSTGRES_IMAGE=%s\n' "$release" "$db_ref" >.env
printf '%s\n' "$node_ref" >node-image.txt
sed "1c FROM $node_ref" source/ops/vps/Dockerfile >Dockerfile.pinned
sudo -n docker build --progress plain -f Dockerfile.pinned -t "latchops-web:$release" source
sudo -n docker compose config --quiet
sudo -n docker compose up -d --wait db
sudo -n docker compose run --rm --no-deps web node node_modules/prisma/build/index.js migrate deploy
sudo -n docker compose up -d --wait web review
sudo -n docker compose ps
