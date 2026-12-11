"""Run controlled deployment checks from the VPS without printing credentials."""
import http.cookiejar
import json
import secrets
import subprocess
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, HTTPRedirectHandler, Request, build_opener

PUBLIC = "https://latchops.dev"
PRIVATE = "http://127.0.0.1:3101"
DEPLOYMENT = Path(__file__).resolve().parent


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


browser = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()), NoRedirect)


def request(origin, path, expected, *, method="GET", payload=None, form=None, headers=None):
    request_headers = dict(headers or {})
    data = None
    if payload is not None:
        data = json.dumps(payload).encode()
        request_headers["Content-Type"] = "application/json"
    if form is not None:
        data = urlencode(form).encode()
        request_headers["Content-Type"] = "application/x-www-form-urlencoded"
    req = Request(origin + path, data=data, headers=request_headers, method=method)
    try:
        response = browser.open(req, timeout=90)
    except HTTPError as error:
        response = error
    with response:
        assert response.code in expected, (path, response.code, expected)
        data = response.read()
        if "application/json" in response.headers.get("content-type", "") and data:
            data = json.loads(data)
        return data, response.headers


def public_smoke():
    landing, _ = request(PUBLIC, "/", {200})
    assert b'href="/review"' not in landing
    _, redirect = request(PUBLIC, "/dashboard", {302, 303, 307})
    assert "/auth/signin" in redirect["Location"] and "localhost" not in redirect["Location"]
    for path in ("/review", "/review/test", "/api/review/meta", "/api/review/incidents"):
        request(PUBLIC, path, {404})
    request(PUBLIC, "/api/v1/cli/incidents/ingest", {401}, method="POST", payload={})

    suffix = secrets.token_hex(6)
    email = f"deploy-smoke-{suffix}@example.invalid"
    password = secrets.token_urlsafe(32)
    request(PUBLIC, "/api/auth/register", {201}, method="POST",
            payload={"name": "Deployment Smoke", "email": email, "password": password})
    csrf, _ = request(PUBLIC, "/api/auth/csrf", {200})
    request(PUBLIC, "/api/auth/callback/credentials", {302, 303, 307}, method="POST",
            form={"csrfToken": csrf["csrfToken"], "email": email, "password": password,
                  "callbackUrl": PUBLIC + "/dashboard"})
    session, _ = request(PUBLIC, "/api/auth/session", {200})
    assert session["user"]["email"] == email
    request(PUBLIC, "/dashboard", {200})
    org, _ = request(PUBLIC, "/api/v1/organizations", {201}, method="POST",
                     payload={"name": f"Deployment Smoke {suffix}"})
    base = "/api/v1/organizations/" + org["organization"]["id"]
    credential = None
    try:
        credential, _ = request(PUBLIC, base + "/cli-credentials", {201}, method="POST",
                                payload={"name": "Disposable deployment smoke"})
        result = subprocess.run(
            ["sudo", "-n", "docker", "compose", "exec", "-T", "web", "sh", "-ec", """
                fixture=$(mktemp -d /tmp/latchops-smoke.XXXXXX)
                trap 'rm -rf -- "$fixture"' EXIT
                cd "$fixture"
                git init -q
                printf 'deployment smoke\n' > README.md
                git add README.md
                git -c user.name=Smoke -c user.email=smoke@example.invalid commit -qm fixture
                node /app/apps/cli/dist/index.js snapshot
            """], cwd=DEPLOYMENT, stdin=subprocess.DEVNULL, check=True, capture_output=True, text=True,
        )
        snapshot = json.loads(result.stdout)
        ingest = "/api/v1/cli/incidents/ingest"
        headers = {"Authorization": "Bearer " + credential["token"], "Idempotency-Key": "smoke-" + suffix}
        body, _ = request(PUBLIC, ingest, {201}, method="POST", payload={"snapshot": snapshot}, headers=headers)
        replay, _ = request(PUBLIC, ingest, {200}, method="POST", payload={"snapshot": snapshot}, headers=headers)
        assert replay["incidentId"] == body["incidentId"] and replay["idempotency"]["replayed"]
        assert body["url"] == PUBLIC + "/incident/" + body["incidentId"]
        request(PUBLIC, "/api/incident/" + body["incidentId"], {200})
        print("HTTPS, login, dashboard, public Review denial, token-gated CLI ingest, replay and incident verified.")
    finally:
        if credential:
            request(PUBLIC, base + "/cli-credentials/" + credential["id"], {204}, method="DELETE")
        csrf, _ = request(PUBLIC, "/api/auth/csrf", {200})
        request(PUBLIC, "/api/auth/signout", {302, 303, 307}, method="POST",
                form={"csrfToken": csrf["csrfToken"], "callbackUrl": PUBLIC})
        request(PUBLIC, "/dashboard", {302, 303, 307})
        print("Smoke CLI credential revoked and test session signed out.")


def private_smoke():
    landing, _ = request(PRIVATE, "/", {200})
    assert b'href="/review"' in landing
    meta, _ = request(PRIVATE, "/api/review/meta", {200})
    assert meta["demoActors"] is False and all("demoToken" not in actor for actor in meta["actors"])
    actors = next(line.split("=", 1)[1] for line in (DEPLOYMENT / "review.env").read_text().splitlines()
                  if line.startswith("REVIEW_ACTORS="))
    tokens = {actor["role"]: {"x-review-actor": actor["token"]} for actor in json.loads(actors)}
    request(PRIVATE, "/api/review/incidents", {401}, method="POST", payload={"scenarioId": "S09"})
    item, _ = request(PRIVATE, "/api/review/incidents", {200}, method="POST",
                      payload={"scenarioId": "S09"}, headers=tokens["requester"])
    route = "/api/review/incidents/" + item["id"]
    before, _ = request(PRIVATE, route + "/execute", {200}, method="POST", headers=tokens["requester"])
    assert before["verdict"] == "BLOCKED" and before["authorized"] is False
    request(PRIVATE, route + "/decision", {200}, method="POST", headers=tokens["approver"],
            payload={"decision": "approve", "alternativeId": "complete_merge",
                     "reason": "Deployment smoke. Keep the reviewed fixture route file."})
    after, _ = request(PRIVATE, route + "/execute", {200}, method="POST", headers=tokens["requester"])
    assert after["verdict"] == "VERIFIED" and after["authorized"] is True
    print("Private Review named actors, blocked unapproved execution and verified isolated S09 recovery.")


private_smoke()
public_smoke()
