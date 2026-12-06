"""Cross-project signup/recovery smoke through an isolated Docker sending fixture.

Read-only Auth360 source/binary. No dashboard, live recipient, existing data or browser tab is used.
"""

import argparse
from collections import defaultdict
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "--fixture",
    type=Path,
    required=True,
    help="Private fixture.json from verify_sending.py --keep",
)
parser.add_argument("--auth360-source", type=Path, required=True)
parser.add_argument("--auth360-binary", type=Path, required=True)
args = parser.parse_args()
fixture = json.loads(args.fixture.read_text())
if not fixture["project"].startswith("relay360-sending-check-") or not Path(
    fixture["state"]
).resolve().is_relative_to(ROOT / "infra/sending/.local"):
    raise SystemExit("Use only a newly created isolated verification fixture.")
api, capture = fixture["api"], fixture["capture"]
keyfile = Path(fixture["state"]) / "service-key"
key = keyfile.read_text().strip()
state = Path(fixture["state"]) / ("auth-" + uuid.uuid4().hex[:8])
state.mkdir(mode=0o700)
container = "auth360-mail-check-" + uuid.uuid4().hex[:8]
process = None
proxy = None
created = False


def wait(check, description, seconds=60):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        try:
            if check():
                return
        except (OSError, urllib.error.URLError, ValueError):
            pass
        time.sleep(0.2)
    raise RuntimeError(description + "; private logs: " + str(state))


def request(origin, path, payload=None, headers=None):
    req = urllib.request.Request(
        origin + path,
        headers={"Content-Type": "application/json", **(headers or {})},
        data=None if payload is None else json.dumps(payload).encode(),
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


def sql(query):
    return subprocess.check_output(
        [
            "docker",
            "exec",
            container,
            "psql",
            "-U",
            "customer",
            "-d",
            "auth360_mail",
            "-At",
            "-c",
            query,
        ],
        text=True,
    ).strip()


def messages(recipient):
    _, data = request(capture, "/api/v1/messages")
    result = []
    for item in data.get("messages", []):
        if any(to.get("Address") == recipient for to in item.get("To", [])):
            _, body = request(capture, "/api/v1/message/" + item["ID"])
            result.append(body.get("Text", ""))
    return result


def link_token(body):
    match = re.search(r"http://[^\s]+\?token=[^\s]+", body)
    if not match:
        raise RuntimeError("Captured identity link missing")
    return urllib.parse.parse_qs(urllib.parse.urlsplit(match.group()).query)["token"][0]


# The proxy deliberately loses one committed acceptance response. No raw bodies/headers logged.
records = defaultdict(list)
blocked = False
dropped = False


class Boundary(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        self.forward()

    def do_POST(self):
        self.forward()

    def forward(self):
        global dropped
        if blocked:
            self.send_response(503)
            self.end_headers()
            return
        body = (
            self.rfile.read(int(self.headers.get("Content-Length", "0")))
            if self.command == "POST"
            else None
        )
        headers = {
            name: self.headers[name]
            for name in ["Authorization", "Idempotency-Key", "Content-Type"]
            if self.headers.get(name)
        }
        req = urllib.request.Request(
            api + self.path, data=body, headers=headers, method=self.command
        )
        try:
            with urllib.request.urlopen(req, timeout=8) as response:
                code, data = response.status, response.read(4096)
        except urllib.error.HTTPError as error:
            code, data = error.code, error.read(4096)
        except OSError:
            self.send_response(503)
            self.end_headers()
            return
        if self.command == "POST":
            records[self.headers.get("Idempotency-Key")].append(
                (
                    hashlib.sha256(body).hexdigest(),
                    code,
                    hashlib.sha256(data).hexdigest(),
                )
            )
        if code == 202 and not dropped:
            dropped = True
            self.connection.shutdown(socket.SHUT_RDWR)
            self.close_connection = True
            return
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(data)


try:
    dbpassword = secrets.token_urlsafe(32)
    db_env = state / "database.env"
    db_env.write_text(
        "POSTGRES_USER=customer\nPOSTGRES_DB=auth360_mail\nPOSTGRES_PASSWORD="
        + dbpassword
        + "\n"
    )
    db_env.chmod(0o600)
    subprocess.run(
        [
            "docker",
            "run",
            "-d",
            "--name",
            container,
            "-p",
            "127.0.0.1::5432",
            "--env-file",
            str(db_env),
            "postgres:17-bookworm",
        ],
        check=True,
        capture_output=True,
    )
    created = True
    wait(
        lambda: subprocess.run(
            ["docker", "exec", container, "pg_isready", "-U", "customer"],
            capture_output=True,
        ).returncode
        == 0,
        "Fixture database unavailable",
    )
    dbport = (
        subprocess.check_output(["docker", "port", container, "5432/tcp"], text=True)
        .strip()
        .rsplit(":", 1)[1]
    )
    private = state / "identity"
    clean = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith(("CUSTOMER_", "RELAY360_", "OTEL_"))
    }
    subprocess.run(
        [
            "uv",
            "run",
            "--with",
            "argon2-cffi==25.1.0",
            "python",
            str(ROOT / "infra/identity/initialize.py"),
        ],
        env={
            **clean,
            "RELAY360_IDENTITY_STATE_DIR": str(private),
            "UV_CACHE_DIR": "/tmp/relay360-uv-cache",
        },
        check=True,
        capture_output=True,
    )
    proxy = ThreadingHTTPServer(("127.0.0.1", 0), Boundary)
    threading.Thread(target=proxy.serve_forever, daemon=True).start()
    with socket.socket() as reservation:
        reservation.bind(("127.0.0.1", 0))
        authport = reservation.getsockname()[1]
    origin = "http://localhost:" + str(authport)
    values = dict(
        line.split("=", 1)
        for line in (private / "identity-api.env").read_text().splitlines()
        if "=" in line
    )
    values = {
        k: v.strip("'") for k, v in values.items() if not k.startswith("CUSTOMER_SMTP_")
    }
    values.update(
        CUSTOMER_DATABASE_URL=f"postgres://customer:{dbpassword}@127.0.0.1:{dbport}/auth360_mail",
        CUSTOMER_PUBLIC_ORIGIN=origin,
        CUSTOMER_BIND_ADDRESS=f"127.0.0.1:{authport}",
        CUSTOMER_MAIL_TRANSPORT="relay360",
        CUSTOMER_RELAY360_ENDPOINT=f"http://127.0.0.1:{proxy.server_port}",
        CUSTOMER_RELAY360_SENDER_ID="identity-email",
        CUSTOMER_RELAY360_SERVICE_KEY_FILE=str(keyfile),
    )
    log = (state / "identity.log").open("w")
    process = subprocess.Popen(
        [str(args.auth360_binary.resolve())],
        cwd=args.auth360_source,
        env={**clean, **values},
        stdout=log,
        stderr=log,
    )
    wait(
        lambda: process.poll() is None and request(origin, "/health/ready")[0] == 200,
        "Auth360 feature binary unavailable",
    )
    subprocess.run(
        ["python3", str(ROOT / "infra/identity/configure.py")],
        env={
            **clean,
            "RELAY360_IDENTITY_STATE_DIR": str(private),
            "RELAY360_IDENTITY_SETUP_API": origin,
            "RELAY360_IDENTITY_PUBLIC_API": origin,
            "RELAY360_IDENTITY_RELAY_ORIGIN": "http://localhost:3000",
        },
        check=True,
        capture_output=True,
    )
    configured = dict(
        line.split("=", 1)
        for line in (private / "relay-api.env").read_text().splitlines()
        if "=" in line
    )
    directory = configured["RELAY360_OIDC_ISSUER"].rsplit("/", 1)[1]
    prefix = "/v1/identity-directories/" + directory + "/auth/"
    email = "identity-smoke-" + uuid.uuid4().hex[:8] + "@example.test"
    password = secrets.token_urlsafe(24)
    assert (
        request(
            origin,
            prefix + "signup",
            {
                "identifier": email,
                "display_name": "Mail verification",
                "password": password,
            },
        )[0]
        == 200
    )
    wait(lambda: len(messages(email)) == 1, "Signup not captured through Relay360")
    wait(
        lambda: any(len(attempts) >= 2 for attempts in records.values()),
        "Lost-response retry not observed",
    )
    retried = next(attempts for attempts in records.values() if len(attempts) >= 2)
    assert len(set(retried)) == 1 and retried[0][1] == 202, (
        "Retry must preserve exact body, key and receipt"
    )
    wait(
        lambda: sql(
            "SELECT count(*) FROM customer_delivery_outbox WHERE status='delivered'"
        )
        == "1",
        "Auth360 did not acknowledge durable API acceptance",
    )
    assert len(messages(email)) == 1, "Ambiguous retry duplicated mail"
    token = link_token(messages(email)[0])
    action = urllib.parse.urlsplit(
        re.search(r"http://[^\s]+\?token=[^\s]+", messages(email)[0]).group()
    ).path.rsplit("/", 1)[1]
    assert action in ("activation", "verification")
    assert request(origin, prefix + action, {"token": token})[0] == 200
    assert request(origin, prefix + "recovery", {"identifier": email})[0] == 200
    wait(lambda: len(messages(email)) == 2, "Recovery not captured through Relay360")
    recovery = next(body for body in messages(email) if "recovery request" in body)
    recovery_token = link_token(recovery)
    assert (
        request(
            origin,
            prefix + "recovery/complete",
            {"token": recovery_token, "new_password": secrets.token_urlsafe(24)},
        )[0]
        == 200
    )
    # A transient dependency outage retains pending encrypted work; no SMTP bypass.
    blocked = True
    other = "pending-" + uuid.uuid4().hex[:8] + "@example.test"
    assert (
        request(
            origin,
            prefix + "signup",
            {
                "identifier": other,
                "display_name": "Pending retry",
                "password": password,
            },
        )[0]
        == 200
    )
    time.sleep(3)
    assert not messages(other)
    assert (
        int(sql("SELECT count(*) FROM customer_delivery_outbox WHERE status='pending'"))
        >= 1
    )
    blocked = False
    wait(
        lambda: len(messages(other)) == 1,
        "Pending mail did not recover after transient outage",
    )
    process.terminate()
    process.wait(timeout=15)
    process = None
    proxy.shutdown()
    proxy.server_close()
    proxy = None
    independent = {
        "channel": "email",
        "sender_id": "identity-email",
        "to": "independent@example.test",
        "purpose": "transactional",
        "subject": "Auth360 is stopped",
        "content": {"type": "text", "body": "Independent sending fixture"},
    }
    assert (
        request(
            api,
            "/v1/messages",
            independent,
            {
                "Authorization": "Bearer " + key,
                "Idempotency-Key": "independent-" + uuid.uuid4().hex,
            },
        )[0]
        == 202
    )
    wait(
        lambda: len(messages("independent@example.test")) == 1,
        "Sending requires Auth360 unexpectedly",
    )
    assert (
        request(
            api,
            "/v1/messages",
            independent,
            {
                "Authorization": "Bearer invalid",
                "Idempotency-Key": "invalid-" + uuid.uuid4().hex,
            },
        )[0]
        == 401
    )
    logs = (state / "identity.log").read_text()
    relaylogs = subprocess.check_output(
        fixture["compose"] + ["logs", "--no-color", "sending-api"], text=True
    )
    assert all(
        value not in logs + relaylogs
        for value in [key, token, recovery_token, password]
    )
    print(
        "PASS: real Auth360 signup/verification/recovery through Docker Relay360 capture; lost acceptance response retried with one receipt/mail; transient outage retained pending work; no web service; Auth360 stopped while service-key auth/dispatch remained functional. No sensitive values logged."
    )
    print("Private verification logs: " + str(state))
finally:
    if process is not None:
        process.terminate()
        try:
            process.wait(timeout=15)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()
    if proxy is not None:
        proxy.shutdown()
        proxy.server_close()
    if created:
        subprocess.run(
            ["docker", "rm", "-f", "-v", container], capture_output=True, check=False
        )
