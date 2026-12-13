#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
site=/etc/nginx/sites-available/latchops.dev
cert=/etc/letsencrypt/live/www.latchops.dev
root=/var/www/latchops-acme
backup=$(mktemp -d "$HOME/latchops-deploy/www-rollback.XXXXXXXX")

test "$(readlink -f /etc/nginx/sites-enabled/latchops.dev)" = "$site"
sudo -n cat "$site" > "$backup/original.conf"
test "$(grep -c '^    server_name latchops.dev;$' "$backup/original.conf")" = 2

rollback() {
    sudo -n install -m 644 "$backup/original.conf" "$site"
    sudo -n nginx -t && sudo -n systemctl reload nginx
}
trap rollback ERR
sed '0,/server_name latchops\.dev;/s//server_name latchops.dev www.latchops.dev;/' "$backup/original.conf" > "$backup/http.conf"
sudo -n install -m 644 "$backup/http.conf" "$site"
sudo -n nginx -t
sudo -n systemctl reload nginx

if ! sudo -n test -s "$cert/fullchain.pem"; then
    sudo -n certbot certonly --webroot --webroot-path "$root" --cert-name www.latchops.dev --domains www.latchops.dev \
        --non-interactive --agree-tos --register-unsafely-without-email \
        --deploy-hook '/usr/sbin/nginx -t -q && /usr/bin/systemctl reload nginx'
fi

cp "$backup/http.conf" "$backup/active.conf"
cat >> "$backup/active.conf" <<'EOF'

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name www.latchops.dev;
    ssl_certificate /etc/letsencrypt/live/www.latchops.dev/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/www.latchops.dev/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    add_header Strict-Transport-Security "max-age=31536000" always;
    return 301 https://latchops.dev$request_uri;
}
EOF
sudo -n install -m 644 "$backup/active.conf" "$site"
sudo -n nginx -t
sudo -n systemctl reload nginx
ready=false
for _ in {1..10}; do
    if result=$(curl -s --max-time 5 --resolve www.latchops.dev:443:127.0.0.1 -o /dev/null -w '%{http_code} %{redirect_url}' 'https://www.latchops.dev/privacy?check=1') &&
        [ "$result" = '301 https://latchops.dev/privacy?check=1' ]; then
        ready=true
        break
    fi
    sleep 1
done
test "$ready" = true
curl -fsS --max-time 10 -o /dev/null https://latchops.dev/
test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' https://latchops.dev/api/review/meta)" = 404
curl -fsS --max-time 10 -o /dev/null https://trainium.shop/
trap - ERR
printf 'Verified www TLS and apex redirect. Rollback config: %s\n' "$backup/original.conf"
