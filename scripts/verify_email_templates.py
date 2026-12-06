#!/usr/bin/env python3
"""Send one saved-template email through disposable localhost PostgreSQL/Postfix fixtures.

Requires RELAY360_TEST_DATABASE_URL for a disposable database, --smtp-port and
--postfix-container. Never use production resources. The Postfix fixture must use
config/postfix/main.cf (outbound transport disabled). Builds/runs the local API.
"""
import argparse
import email.header
import json
import mailbox
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import urllib.parse
import uuid

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--smtp-port", type=int, required=True)
    parser.add_argument("--postfix-container", required=True)
    args = parser.parse_args()
    if not args.postfix_container.startswith("relay360-template-fixture-"):
        parser.error("select a disposable relay360-template-fixture- container")
    smtp_bound = subprocess.check_output(["docker", "port", args.postfix_container, "25"], text=True).strip()
    assert smtp_bound == "127.0.0.1:" + str(args.smtp_port), "select the matching disposable SMTP fixture"
    database = os.environ["RELAY360_TEST_DATABASE_URL"]
    if urllib.parse.urlparse(database).hostname not in ("127.0.0.1", "localhost"):
        parser.error("the disposable PostgreSQL fixture must use localhost")
    def postfix(*command):
        return subprocess.check_output(["docker", "exec", args.postfix_container, *command], text=True)
    assert postfix("postconf", "-h", "default_transport").strip() == "error:outbound delivery disabled in local SMTP stack"
    assert postfix("postconf", "-h", "relay_transport").strip() == "error:outbound relay disabled in local SMTP stack"
    subprocess.run(["cargo", "build", "-p", "relay360-api", "--locked"], cwd=ROOT, check=True)
    token = uuid.uuid4().hex
    # Bootstrap identity is database-scoped, so every smoke run needs its own schema.
    db_container = args.postfix_container.replace("-smtp-", "-db-")
    bound = subprocess.check_output(["docker", "port", db_container, "5432"], text=True).strip()
    assert bound == "127.0.0.1:" + str(urllib.parse.urlparse(database).port), "select the matching disposable database fixture"
    schema = "template_check_" + token
    def sql(statement):
        subprocess.run(["docker", "exec", db_container, "psql", "-U", "fixture", "-d", "fixture", "-c", statement], check=True, stdout=subprocess.DEVNULL)
    sql("CREATE SCHEMA " + schema)
    database += ("&" if "?" in database else "?") + "options=" + urllib.parse.quote("-c search_path=" + schema)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    origin = "http://127.0.0.1:" + str(port)
    with tempfile.TemporaryDirectory(prefix="relay360-template-check-") as directory:
        policy = Path(directory) / "policy.json"
        policy.write_text(json.dumps({"senders": [{"tenant": "fixture-" + token, "id": "mail", "verified": True, "provider": {"type": "smtp", "host": "127.0.0.1", "port": args.smtp_port, "from": "fixture@relay360.test", "tls": "none"}}]}))
        env = dict(os.environ, RELAY360_BIND="127.0.0.1:" + str(port), RELAY360_DATABASE_URL=database, RELAY360_DELIVERY_CONFIG=str(policy), RELAY360_DELIVERY_MODE="live", RELAY360_API_KEY="fixture-" + token, RELAY360_TENANT="fixture-" + token, RELAY360_ENABLE_SMS="false", RELAY360_ENABLE_WHATSAPP="false")
        env.pop("RELAY360_DATABASE", None)
        def start():
            return subprocess.Popen([str(ROOT / "target/debug/relay360-api")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        def request(method, path, payload=None, key=None):
            headers = {"Authorization": "Bearer fixture-" + token}
            if payload is not None:
                headers["Content-Type"] = "application/json"
            if key:
                headers["Idempotency-Key"] = key
            req = urllib.request.Request(origin + path, method=method, headers=headers, data=json.dumps(payload).encode() if payload is not None else None)
            with urllib.request.urlopen(req, timeout=5) as response:
                return json.load(response) if response.status != 204 else None
        def ready(process):
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline:
                assert process.poll() is None, "fixture API failed to start"
                try:
                    request("GET", "/v1/email-templates")
                    return
                except (urllib.error.URLError, ConnectionError):
                    time.sleep(0.1)
            raise AssertionError("fixture API startup timed out")
        process = start()
        try:
            ready(process)
            template = {"name": "confirm-" + token, "subject": "Confirm {{name}}", "format": "html", "body": '<p>Hello {{name}}</p><a href="{{url:link}}">Confirm</a>'}
            values = {"name": "Alex <fixture>", "link": "https://app.example.test/confirm?token=" + token + "&example=1"}
            preview = request("POST", "/v1/email-templates/preview", {"template": template, "values": values})
            assert "&lt;fixture&gt;" in preview["content"]["body"]
            request("POST", "/v1/email-templates", template)
            process.terminate()
            process.wait(timeout=10)
            process = start()
            ready(process)
            assert template in request("GET", "/v1/email-templates")
            payload = {"channel": "email", "sender_id": "mail", "to": "fixture@relay360.test", "purpose": "transactional", "content": {"type": "saved_template", "name": template["name"], "values": values}}
            receipt = request("POST", "/v1/messages", payload, token)
            template["body"] = "Changed after acceptance"
            request("POST", "/v1/email-templates", template)
            assert request("POST", "/v1/messages", payload, token) == receipt
            deadline = time.monotonic() + 20
            while request("GET", "/v1/messages/" + receipt["message_id"])["status"] != "submitted":
                assert time.monotonic() < deadline, "SMTP dispatch did not complete"
                time.sleep(0.1)
            expected_id = "<attempt_" + receipt["message_id"] + "@relay360.invalid>"
            while True:
                path = Path(directory) / "mailbox"
                path.write_text(postfix("cat", "/var/mail/fixture"))
                box = mailbox.mbox(path)
                messages = [m for m in box if m.get("Message-ID") == expected_id]
                box.close()
                if messages:
                    break
                assert time.monotonic() < deadline, "Postfix mailbox delivery timed out"
                time.sleep(0.1)
            assert len(messages) == 1
            message = messages[0]
            subject = str(email.header.make_header(email.header.decode_header(message["Subject"])))
            assert subject == "Confirm Alex <fixture>"
            assert message.get_content_type() == "text/html"
            assert message.get_payload(decode=True).decode(message.get_content_charset() or "utf-8").rstrip("\r\n") == preview["content"]["body"]
            print("PASS: saved template -> preview -> save -> API restart -> render snapshot -> durable dispatch -> Postfix mailbox; replay produced one delivery")
        finally:
            process.terminate()
            process.wait(timeout=10)
            sql("DROP SCHEMA " + schema + " CASCADE")


if __name__ == "__main__":
    main()
