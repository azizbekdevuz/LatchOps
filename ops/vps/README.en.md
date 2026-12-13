# LatchOps VPS deployment

[한국어](./README.md)

The Compose project runs a public web service on host loopback port 3100, a separate Recovery Review on loopback port 3101, and PostgreSQL on a private network without a host port. The services use separate secrets. Only the public web service sits behind the LatchOps Nginx virtual host.

## Stage and activate

1. Verify that both ports and the LatchOps Nginx paths are unused. Save the existing vhost health results. Run `python ops/vps/package-source.py` locally. Transfer the resulting `source.tar.gz` into a mode-700 deployment directory using SSH and verify its SHA-256.
2. In that directory, extract `ops/vps/stage.sh` from the archive into `stage.sh` and run `bash stage.sh`. It generates server-only configuration, records the Node and PostgreSQL image digests, builds the frozen dependencies, applies Prisma migrations and starts the health-checked services.
3. Place `activate.sh` beside the staged files and run it. It creates the LatchOps-only HTTP-01 virtual host and then enables HTTPS for `latchops.dev`. It requires the apex to resolve to this VPS and uses a graceful Nginx reload. Only add the `www` alias once its DNS and certificate are ready.
4. Place `smoke.py` and `backup-check.sh` in the deployment directory. Run `python3 smoke.py` and `bash backup-check.sh`. The former uses synthetic incident data, revokes its temporary CLI credential and signs out. The latter tests a copy of PostgreSQL in a disposable database. Store a separate encrypted off-host copy and arrange rotation before relying on the VPS for durable production data.

The public site supports signed-in JSON snapshot import, incident records, recovery plans, and follow-up snapshot verification. It accepts CLI uploads with a scoped API token. Google and Kakao require their credential pairs in the public service’s `web.env` and provider registration of the exact HTTPS callbacks `https://latchops.dev/api/auth/callback/google` and `https://latchops.dev/api/auth/callback/kakao`. The public process keeps Review disabled. The proxy independently rejects `/review` and `/api/review`. The private instance uses named Review actors, persistent SQLite and an isolated container with no provider credentials. From an authorized SSH account, use `ssh -N -L 3101:127.0.0.1:3101 ubuntu@trainium.shop` and open `http://127.0.0.1:3101/review`. Share the required actor tokens only through private authorized channels. Model generation requires separate provisioning.

Private Review selects Claude by default. Set `LATCHOPS_REVIEW_PROVIDER=ollama` in the Compose project’s `.env` for local inference. To enable Claude, provision its dedicated key and confirmed allowance in the private `review.env` using the [local setup guide](../../docs/submission/PROFESSOR_LOCAL_SETUP_KO.en.md).

After `www.latchops.dev` resolves to this VPS, run `bash enable-www.sh` from the deployment sources. It provisions a separate webroot certificate and verifies an HTTPS redirect to the canonical apex, preserving path and query. OAuth callbacks stay on the apex. The command prints the prior LatchOps virtual host configuration path for rollback.

## Rollback

Remove only the `/etc/nginx/sites-enabled/latchops.dev` symlink, then validate Nginx and reload gracefully. Keep the archived site configuration and PostgreSQL and Review volumes. To roll back an app update, restore the prior `LATCHOPS_IMAGE` value in the deployment directory and recreate only `web` and `review` with the LatchOps Compose project. Restore a database backup only if the change needs a schema rollback and the backup has been tested. Leave other virtual hosts and services in place.
