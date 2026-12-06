"""Verify standalone durable Docker delivery against capture, preserving all existing services."""

import argparse
import ipaddress
import json
import os
from pathlib import Path
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--skip-build", action="store_true")
parser.add_argument(
    "--keep",
    action="store_true",
    help="Keep only this newly created fixture stack for coordinated Auth360 smoke",
)
args = parser.parse_args()
fixture_root = ROOT / "infra/sending/.local"
fixture_root.mkdir(mode=0o700, parents=True, exist_ok=True)
state = Path(tempfile.mkdtemp(prefix="check-", dir=fixture_root))
project = "relay360-sending-check-" + uuid.uuid4().hex[:8]
subprocess.run(
    ["python3", "scripts/initialize_sending.py", "--state", str(state)],
    cwd=ROOT,
    check=True,
    capture_output=True,
)
# Independent short networks avoid exhausting/changing Docker's existing default pools.
ids = subprocess.check_output(["docker", "network", "ls", "-q"], text=True).split()
networks = (
    json.loads(
        subprocess.check_output(["docker", "network", "inspect", *ids], text=True)
    )
    if ids
    else []
)
used = [
    ipaddress.ip_network(c["Subnet"])
    for n in networks
    for c in (n["IPAM"].get("Config") or [])
    if c.get("Subnet")
]
subnet = next(
    str(n)
    for n in ipaddress.ip_network("10.252.0.0/16").subnets(new_prefix=28)
    if not any(n.version == x.version and n.overlaps(x) for x in used)
)
override = state / "isolation.json"
override.write_text(
    json.dumps({"networks": {"default": {"ipam": {"config": [{"subnet": subnet}]}}}})
)
env = {**os.environ, "SENDING_API_PORT": "0", "SENDING_CAPTURE_PORT": "0"}
base = [
    "docker",
    "compose",
    "--env-file",
    str(state / "compose.env"),
    "-p",
    project,
    "-f",
    str(ROOT / "infra/sending/compose.yml"),
    "-f",
    str(ROOT / "infra/sending/compose.local.yml"),
    "-f",
    str(override),
]


def compose(*commands, check=True):
    return subprocess.run(
        base + list(commands),
        cwd=ROOT,
        env=env,
        check=check,
        capture_output=True,
        text=True,
        timeout=600,
    )


def request(path, payload=None, key=None, idem=None):
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    if idem:
        headers["Idempotency-Key"] = idem
    req = urllib.request.Request(
        origin + path,
        data=None if payload is None else json.dumps(payload).encode(),
        headers=headers,
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


def poll(check, description):
    for _ in range(100):
        if check():
            return
        time.sleep(0.2)
    raise RuntimeError(description)


started = False
passed = False
try:
    compose("config", "--quiet")
    if not args.skip_build:
        compose("build", "sending-api")
    started = True
    compose("up", "-d", "--wait", "--wait-timeout", "120")
    origin = (
        "http://127.0.0.1:"
        + compose("port", "sending-api", "8080").stdout.strip().rsplit(":", 1)[1]
    )
    capture = (
        "http://127.0.0.1:"
        + compose("port", "capture", "8025").stdout.strip().rsplit(":", 1)[1]
    )
    key = (state / "service-key").read_text().strip()
    payload = {
        "channel": "email",
        "sender_id": "identity-email",
        "to": "fixture@example.test",
        "purpose": "transactional",
        "subject": "Standalone fixture",
        "content": {"type": "text", "body": "secret-link-canary-is-never-logged"},
    }
    assert request("/v1/messages", payload, idem="unauthorized")[0] == 401
    assert request("/v1/messages", payload, key="wrong-key", idem="wrong-key")[0] == 401
    code, receipt = request("/v1/messages", payload, key, "stable-auth360-job")
    assert code == 202 and receipt["status"] == "queued"
    assert request("/v1/messages", payload, key, "stable-auth360-job") == (202, receipt)
    changed = {**payload, "subject": "Changed payload"}
    assert request("/v1/messages", changed, key, "stable-auth360-job")[0] == 409
    assert request(
        "/v1/messages",
        {**payload, "sender_id": "other-tenant-sender"},
        key,
        "wrong-sender",
    )[0] in (400, 403, 422)
    poll(
        lambda: request("/v1/messages/" + receipt["message_id"], key=key)[1]["status"]
        == "submitted",
        "SMTP capture dispatch unavailable",
    )

    def mail_count():
        with urllib.request.urlopen(
            capture + "/api/v1/messages", timeout=5
        ) as response:
            return json.load(response)["total"]

    poll(lambda: mail_count() == 1, "Expected exactly one captured mail")
    # Host restart preserves both acceptance receipts and queue data. No identity/dashboard exists.
    compose("restart", "sending-api")
    origin = (
        "http://127.0.0.1:"
        + compose("port", "sending-api", "8080").stdout.strip().rsplit(":", 1)[1]
    )
    poll(
        lambda: compose(
            "exec",
            "-T",
            "sending-api",
            "python3",
            "/usr/local/lib/relay360-sending.py",
            "--healthcheck",
            check=False,
        ).returncode
        == 0,
        "Restart failed",
    )
    assert request("/v1/messages", payload, key, "stable-auth360-job") == (202, receipt)
    assert mail_count() == 1
    second = {**payload, "subject": "Independent send after restart"}
    assert request("/v1/messages", second, key, "second-job")[0] == 202
    poll(lambda: mail_count() == 2, "Independent dispatch after restart unavailable")
    inspect = json.loads(
        subprocess.check_output(
            ["docker", "inspect", compose("ps", "-q", "sending-api").stdout.strip()],
            text=True,
        )
    )[0]
    assert not any(key in value for value in inspect["Config"]["Env"])
    processes = subprocess.check_output(
        ["docker", "top", inspect["Id"], "-eo", "pid,uid,comm"], text=True
    ).splitlines()
    assert any(line.split()[1:] == ["65532", "relay360-api"] for line in processes)
    logs = compose("logs", "--no-color").stdout
    assert key not in logs and payload["content"]["body"] not in logs
    print(
        "PASS: standalone key authentication, exact sender isolation, durable acceptance/replay, conflict rejection, restart persistence and capture SMTP dispatch. No dashboard or Auth360 service exists in this stack."
    )
    passed = True
    if args.keep:
        # Private state contains only file paths and fixture endpoints; never print the service key.
        (state / "fixture.json").write_text(
            json.dumps(
                {
                    "project": project,
                    "api": origin,
                    "capture": capture,
                    "compose": base,
                    "state": str(state),
                }
            )
        )
        print(
            "Fixture kept for cross-project verification: "
            + str(state / "fixture.json")
        )
except subprocess.CalledProcessError as error:
    raise RuntimeError(
        "Sending verification command failed; private fixture state: " + str(state)
    ) from error
finally:
    if started and (not args.keep or not passed):
        compose("down", "--volumes", "--remove-orphans", check=False)
        print("Removed only the isolated sending fixture services and volumes.")
