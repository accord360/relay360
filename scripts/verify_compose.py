#!/usr/bin/env python3
"""Isolated, simulated-only Compose smoke test; removes only its own test volume."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from urllib.parse import quote
import uuid

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default="relay360-check-" + uuid.uuid4().hex[:12])
    parser.add_argument("--skip-build", action="store_true")
    parser.add_argument("--skip-rust-tests", action="store_true")
    args = parser.parse_args()
    if not args.project.startswith(("relay360-check-", "relay360-verify-")):
        parser.error("use a dedicated relay360-check- or relay360-verify- project")
    env = dict(os.environ, RELAY360_PORT="0",
               RELAY360_TENANT="local", RELAY360_DELIVERY_MODE="simulate", RELAY360_CONSOLE_MODE="simulate", RELAY360_ENABLE_SMS="false", RELAY360_ENABLE_WHATSAPP="false",
               RELAY360_BOOTSTRAP_POLICY=str(ROOT / "config/simulation.json"),
               SENDGRID_API_KEY="", GUPSHUP_API_KEY="", TWILIO_AUTH_TOKEN="")
    overlay_directory = tempfile.TemporaryDirectory(prefix="relay360-overlay-")
    overlay = Path(overlay_directory.name) / "test.yml"
    overlay.write_text('services:\n  db:\n    ports: ["127.0.0.1:0:5432"]\n')
    base = ["docker", "compose", "-f", str(ROOT / "docker-compose.yml"), "-f", str(overlay), "-p", args.project, "--profile", "full"]

    def compose(*command, check=True):
        return subprocess.run(base + list(command), cwd=ROOT, env=env, check=check,
                              text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                              timeout=300)

    def output(*command):
        return compose(*command).stdout.strip()

    # Inherit API/database credentials from root .env using Compose's interpolation rules.
    resolved = json.loads(output("config", "--format", "json"))
    api_key = resolved["services"]["api"]["environment"]["RELAY360_API_KEY"]
    database_password = resolved["services"]["db"]["environment"]["POSTGRES_PASSWORD"]
    def redact(value):
        return value.replace(api_key, "[redacted]").replace(database_password, "[redacted]")

    volume_name = args.project + "_relay360-postgres-data"
    if output("ps", "-aq"):
        raise RuntimeError("refusing to reuse an existing project's containers")
    existing = subprocess.run(["docker", "volume", "inspect", volume_name],
                              capture_output=True, timeout=20)
    if existing.returncode == 0:
        raise RuntimeError("refusing to reuse an existing project's volume")
    print("Isolated project:", args.project, flush=True)
    compose("config", "--quiet")
    if not args.skip_build:
        compose("build", "api", "smtp")
    created = False
    try:
        created = True  # up may fail after creating some resources; still clean those up.
        compose("up", "-d", "--no-build", "--wait", "api")
        first_container = output("ps", "-q", "api")
        port = output("port", "api", "8080").rsplit(":", 1)[1]
        api = "http://127.0.0.1:" + port

        def request(method, path, payload=None, key=None, expected=200, auth=None):
            auth = api_key if auth is None else auth
            headers = {"Authorization": "Bearer " + auth}
            if key:
                headers["Idempotency-Key"] = key
            if payload is not None:
                headers["Content-Type"] = "application/json"
            req = urllib.request.Request(api + path, method=method, headers=headers,
                                         data=json.dumps(payload).encode() if payload is not None else None)
            try:
                response = urllib.request.urlopen(req, timeout=5)
            except urllib.error.HTTPError as error:
                response = error
            assert response.code == expected, (response.code, response.read().decode())
            return json.load(response)

        payloads = [
            {"channel":"email","sender_id":"local-email","to":"fixture@relay360.test","purpose":"transactional","subject":"Fixture","content":{"type":"text","body":"Internal email"}},
            {"channel":"email","sender_id":"local-email","to":"fixture@relay360.test","purpose":"transactional","subject":"HTML fixture","content":{"type":"html","body":"<b>Internal email</b>"}},
        ]
        for index, disabled in enumerate([
            {"channel":"sms","sender_id":"local-sms","to":"+15555550101","body":"Blocked fixture"},
            {"channel":"whatsapp","sender_id":"local-whatsapp","to":"+15555550101","template_id":"order","parameters":{"order_number":"42","name":"Ada"}},
        ]):
            request("POST","/v1/messages",disabled,f"disabled-{index}",403)
        receipts = [request("POST", "/v1/messages", p, f"fixture-{i}", 202) for i, p in enumerate(payloads)]
        deadline = time.monotonic() + 15
        for receipt in receipts:
            while True:
                status = request("GET", "/v1/messages/" + receipt["message_id"])["status"]
                if status == "submitted":
                    break
                assert status in ("queued", "delivery_unknown") and time.monotonic() < deadline, status
                time.sleep(0.1)
        # Full includes Postfix, but simulated dispatch must never submit to it.
        compose("exec", "-T", "smtp", "sh", "-c", "test ! -s /var/mail/fixture")
        request("GET", "/v1/messages/" + receipts[0]["message_id"], expected=401, auth="wrong")
        assert output("exec", "-T", "api", "id", "-u") == "65532"
        first_database = output("ps", "-q", "db")
        assert output("exec", "-T", "db", "stat", "-c", "%u", "/var/lib/postgresql/data") == output("exec", "-T", "db", "id", "-u", "postgres")
        inspect = json.loads(subprocess.check_output(["docker", "inspect", first_database], text=True))[0]
        assert any(m["Type"] == "volume" and m["Name"] == volume_name and m["Destination"] == "/var/lib/postgresql/data" for m in inspect["Mounts"])
        if not args.skip_rust_tests:
            pg_port = output("port", "db", "5432").rsplit(":", 1)[1]
            test_env = dict(env, RELAY360_TEST_DATABASE_URL=f"postgresql://relay360:{quote(database_password, safe='')}@127.0.0.1:{pg_port}/relay360?sslmode=disable")
            rust = subprocess.run(["cargo", "test", "--workspace", "--locked", "--offline", "--", "--include-ignored"], cwd=ROOT, env=test_env, text=True, capture_output=True, timeout=300)
            assert rust.returncode == 0, redact(rust.stdout + rust.stderr)
            print("PASS: complete Rust suite, including PostgreSQL-backed provider/API/SDK and recovery tests.", flush=True)

        def snapshot():
            query = "SELECT json_build_object('count',(SELECT count(*) FROM messages),'outcomes',(SELECT json_agg(json_build_object('status',status,'provider_id',provider_id)) FROM messages),'identity',(SELECT value::json FROM settings WHERE key='api_identity'),'policy',(SELECT value::json FROM settings WHERE key='delivery_policy'),'migration',(SELECT max(version) FROM schema_migrations))"
            return json.loads(output("exec", "-T", "db", "psql", "-U", "relay360", "-d", "relay360", "-At", "-c", query))
        with tempfile.TemporaryDirectory(prefix="relay360-compose-") as directory:
            directory = Path(directory)
            policy = json.loads((ROOT / "config/simulation.json").read_text())
            policy["senders"][0]["verified"] = False
            updated = directory / "policy.json"
            updated.write_text(json.dumps(policy))
            compose("cp", str(updated), "api:/tmp/policy.json")
            compose("exec", "-T", "api", "relay360-api", "--import-policy", "/tmp/policy.json")
            request("POST", "/v1/messages", payloads[1], "sender-disabled", 403)
            # A new process sharing the named volume must reject a different tenant/key.
            for name, value in [("RELAY360_TENANT", "foreign"), ("RELAY360_API_KEY", "changed-key")]:
                rejected = compose("run", "--rm", "--no-deps", "-e", name + "=" + value, "api", check=False)
                assert rejected.returncode != 0 and "persisted identity" in rejected.stderr, rejected.stderr
            saved = snapshot()
            assert saved["count"] == len(payloads) and saved["migration"] == 2
            assert all(row["status"] == '\"submitted\"' and row["provider_id"].startswith("simulated_") for row in saved["outcomes"])
            assert saved["identity"]["tenant"] == "local" and api_key not in json.dumps(saved["identity"])
            assert not saved["policy"]["senders"][0]["verified"]
            # Reconnect after a DB-only restart without replaying provider calls.
            compose("restart", "db")
            compose("up", "-d", "--no-build", "--wait", "db")
            deadline = time.monotonic() + 15
            while True:
                try:
                    assert request("GET", "/v1/messages/" + receipts[0]["message_id"])["status"] == "submitted"
                    break
                except AssertionError:
                    if time.monotonic() >= deadline:
                        raise
                    time.sleep(0.2)
            compose("down")  # Keep volume and recreate both container and network.
            compose("up", "-d", "--no-build", "--wait", "api")
            assert output("ps", "-q", "api") != first_container
            assert output("ps", "-q", "db") != first_database
            api = "http://127.0.0.1:" + output("port", "api", "8080").rsplit(":", 1)[1]
            for i, (payload, receipt) in enumerate(zip(payloads, receipts)):
                assert request("POST", "/v1/messages", payload, f"fixture-{i}", 202) == receipt
                assert request("GET", "/v1/messages/" + receipt["message_id"])["status"] == "submitted"
            changed = dict(payloads[-1], content={"type":"html","body":"Different"})
            request("POST", "/v1/messages", changed, "fixture-4", 409)
            request("POST", "/v1/messages", payloads[1], "still-suppressed", 403)
            assert snapshot() == saved
        print("PASS: non-root full stack, two simulated email paths and disabled phone channels, authentication, named volume, "
              "PostgreSQL tenant/key fingerprint, sender policy, receipts, statuses, provider IDs, "
              "DB reconnection, recreation/replay and conflict. No real delivery asserted.", flush=True)
    except Exception:
        logs = compose("logs", "--no-color", "--tail", "50", check=False)
        print(logs.stdout, flush=True)
        raise
    finally:
        if created:
            compose("down", "--volumes", "--remove-orphans")
            print("Removed only isolated test project containers/network/PostgreSQL volume.", flush=True)
        overlay_directory.cleanup()


if __name__ == "__main__":
    main()
