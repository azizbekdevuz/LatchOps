#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
available=/etc/nginx/sites-available/latchops.dev
enabled=/etc/nginx/sites-enabled/latchops.dev
root=/var/www/latchops-acme
curl -fsS --max-time 10 http://127.0.0.1:3100/ -o /dev/null
test "$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:3100/api/review/meta)" = 404
curl -fsS --max-time 10 http://127.0.0.1:3101/api/review/meta -o /dev/null
sudo -n test ! -e "$enabled"
if sudo -n test -e "$available"; then
    # Retry only when the previous activation generated this exact vhost.
    sudo -n cmp -s nginx-active.conf "$available"
fi
sudo -n install -d -m 755 "$root/.well-known/acme-challenge"
sudo -n install -m 644 nginx-http.conf "$available"
sudo -n ln -s "$available" "$enabled"
rollback() {
    if [ "$(readlink "$enabled")" = "$available" ]; then
        sudo -n unlink "$enabled"
        sudo -n nginx -t && sudo -n systemctl reload nginx
    fi
}
trap rollback ERR
sudo -n nginx -t
sudo -n systemctl reload nginx
if ! sudo -n test -s /etc/letsencrypt/live/latchops.dev/fullchain.pem; then
    sudo -n certbot certonly --webroot --webroot-path "$root" --cert-name latchops.dev --domains latchops.dev \
        --non-interactive --agree-tos --register-unsafely-without-email \
        --deploy-hook '/usr/sbin/nginx -t -q && /usr/bin/systemctl reload nginx'
fi
sed 's/return 503;/return 301 https:\/\/latchops.dev$request_uri;/' nginx-http.conf >nginx-active.conf
cat nginx-https.conf >>nginx-active.conf
sudo -n install -m 644 nginx-active.conf "$available"
sudo -n nginx -t
sudo -n systemctl reload nginx
live=false
for _ in {1..15}; do
    if curl -fs --max-time 5 --resolve latchops.dev:443:127.0.0.1 https://latchops.dev/ -o /dev/null; then
        live=true
        break
    fi
    sleep 1
done
test "$live" = true
for route in /review /review/example /api/review/meta; do
    test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "https://latchops.dev$route")" = 404
done
trap - ERR
