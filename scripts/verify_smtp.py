"""Verify one fixture email through the isolated Relay360/Postfix local stack."""
import argparse
import json
import mailbox
import subprocess
import tempfile
import time
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", default="relay360")
    parser.add_argument("--expected-text", help="Require this unique text in an existing message body")
    parser.add_argument("--message-id", help="Verify an existing dashboard send instead of sending another")
    args = parser.parse_args()
    if not (args.project == "relay360" or args.project.startswith("relay360-")):
        parser.error("use relay360 or a dedicated relay360- project")
    base = ["docker", "compose", "-f", str(ROOT / "docker-compose.yml"), "-p", args.project, "--profile", "smtp"]

    def compose(*command):
        return subprocess.run(base + list(command), check=True, capture_output=True, text=True, timeout=30).stdout.strip()

    # Resolve root .env with Compose's own dotenv/interpolation rules. Never print credentials.
    resolved = json.loads(compose("config", "--format", "json"))
    api_key = resolved["services"]["api"]["environment"]["RELAY360_API_KEY"]
    api_id = compose("ps", "-q", "api")
    running = json.loads(subprocess.check_output(["docker", "inspect", api_id], text=True))[0]
    running_env = dict(item.split("=", 1) for item in running["Config"]["Env"] if "=" in item)
    if running_env.get("RELAY360_API_KEY") != api_key:
        raise RuntimeError("Running API uses different credentials from root .env; select the matching project or create a fresh root-configured project. Existing database identities must not be reset.")
    if running_env.get("RELAY360_DELIVERY_MODE") != "live":
        raise RuntimeError("The running API is not using real SMTP dispatch; intentionally select the restricted local SMTP policy before this check.")
    print("PASS: running API credentials match resolved root settings", flush=True)
    port = compose("port", "api", "8080").rsplit(":", 1)[1]
    origin = "http://127.0.0.1:" + port
    token = "relay360-smtp-" + uuid.uuid4().hex

    def request(method, path, payload=None):
        headers = {"Authorization": "Bearer " + api_key, "Idempotency-Key": token}
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload).encode()
        with urllib.request.urlopen(urllib.request.Request(origin + path, data=data, method=method, headers=headers), timeout=5) as response:
            return json.load(response)

    message_id = args.message_id
    if not message_id:
        payload = {"channel": "email", "sender_id": "local-email", "to": "fixture@relay360.test",
                   "purpose": "transactional", "subject": "Relay360 local SMTP verification " + token,
                   "content": {"type": "text", "body": "Local Postfix mailbox verification: " + token}}
        receipt = request("POST", "/v1/messages", payload)
        message_id = receipt["message_id"]
        assert request("POST", "/v1/messages", payload) == receipt, "idempotency must replay the original receipt"
    assert message_id.startswith("msg_") and message_id.replace("_", "").isalnum(), "invalid message ID"
    deadline = time.monotonic() + 30
    while True:
        status = request("GET", "/v1/messages/" + message_id)["status"]
        if status == "submitted":
            break
        assert status in ("queued", "delivery_unknown") and time.monotonic() < deadline, status
        time.sleep(0.2)
    expected_id = "<attempt_" + message_id + "@relay360.invalid>"
    while True:
        result = subprocess.run(base + ["exec", "-T", "smtp", "cat", "/var/mail/fixture"], check=False, capture_output=True, timeout=10)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "mailbox"
            path.write_bytes(result.stdout)
            messages = [m for m in mailbox.mbox(path) if m.get("Message-ID") == expected_id]
        if messages:
            break
        assert time.monotonic() < deadline, "Submitted but local mailbox receipt not observed"
        time.sleep(0.2)
    assert len(messages) == 1, "expected exactly one local delivery for this attempt"
    message = messages[0]
    assert message["To"] == "fixture@relay360.test"
    assert message["From"] == "fixture@relay360.test"
    expected_text = args.expected_text if args.message_id else token
    if expected_text:
        assert expected_text in message.get_payload(decode=True).decode(message.get_content_charset() or "utf-8")
    print(json.dumps({"message_id": message_id, "api_status": status, "mailbox_matches": len(messages),
                      "smtp_message_id": expected_id, "subject": message["Subject"], "body_verified": bool(expected_text),
                      "result": "PASS: API -> durable dispatcher -> SMTP -> Postfix local mailbox"}, indent=2))


if __name__ == "__main__":
    main()
