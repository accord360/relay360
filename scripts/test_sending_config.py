"""Meaningful startup policy/secret boundary checks; no Docker or live SMTP required."""

import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "sending_entrypoint", ROOT / "infra/sending/entrypoint.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class SendingConfigurationTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.env = {
            "RELAY360_SENDING_ENVIRONMENT": "production",
            "SENDING_SMTP_HOST": "smtp.example.com",
            "SENDING_SMTP_PORT": "587",
            "SENDING_SMTP_TLS": "starttls",
            "SENDING_FROM": "identity@example.com",
            "SENDING_VERIFIED_DOMAIN": "example.com",
            "SENDING_SENDER_VERIFIED": "true",
            "RELAY360_DASHBOARD_GATEWAY_SECRET": "must-be-discarded",
            "RELAY360_OIDC_ISSUER": "must-be-discarded",
            "RELAY360_DELIVERY_MODE": "simulate",
            "RELAY360_ENABLE_SMS": "true",
        }
        for name, value in [
            ("RELAY360_API_KEY", "x" * 48),
            ("POSTGRES_PASSWORD", "p" * 30 + "?#@"),
            ("SMTP_AUTH_USERNAME", "smtp-user-canary"),
            ("SMTP_AUTH_PASSWORD", "smtp-password-canary"),
        ]:
            path = Path(self.directory.name) / name
            path.write_text(value + "\n")
            self.env[name + "_FILE"] = str(path)

    def test_production_pins_tenant_sender_live_queue_and_authenticated_tls(self):
        runtime, policy = module.configure(self.env)
        self.assertEqual(runtime["RELAY360_TENANT"], "auth360-identity")
        self.assertEqual(runtime["RELAY360_DELIVERY_MODE"], "live")
        self.assertEqual(runtime["RELAY360_ENABLE_SMS"], "false")
        self.assertNotIn("RELAY360_OIDC_ISSUER", runtime)
        self.assertNotIn("RELAY360_DASHBOARD_GATEWAY_SECRET", runtime)
        self.assertIn("%3F%23%40", runtime["RELAY360_DATABASE_URL"])
        sender = policy["senders"][0]
        self.assertEqual(
            (sender["tenant"], sender["id"], sender["verified"]),
            ("auth360-identity", "identity-email", True),
        )
        self.assertEqual(sender["provider"]["username_env"], "SMTP_AUTH_USERNAME")
        self.assertFalse(policy["simulation_only"])
        self.assertNotIn("smtp-password-canary", str(policy))

    def test_missing_secrets_invalid_sender_and_plaintext_fail_closed(self):
        for key, value in [
            ("RELAY360_API_KEY_FILE", "/missing"),
            ("SMTP_AUTH_PASSWORD_FILE", "/missing"),
            ("SENDING_SMTP_TLS", "none"),
            ("SENDING_SENDER_VERIFIED", "false"),
            ("SENDING_VERIFIED_DOMAIN", "other.example.com"),
            ("SENDING_FROM", "bad\nHeader@example.com"),
            ("SENDING_SMTP_HOST", "capture"),
            ("RELAY360_SENDING_ENVIRONMENT", "typo"),
        ]:
            with self.subTest(key=key):
                with self.assertRaises(module.ConfigurationError) as error:
                    module.configure({**self.env, key: value})
                self.assertNotIn("canary", str(error.exception))

    def test_local_uses_same_tenant_and_live_adapter_with_explicit_capture(self):
        runtime, policy = module.configure(
            {
                **self.env,
                "RELAY360_SENDING_ENVIRONMENT": "local",
                "SENDING_SMTP_HOST": "capture",
                "SENDING_SMTP_PORT": "1025",
                "SENDING_SMTP_TLS": "none",
            }
        )
        self.assertEqual(runtime["RELAY360_DELIVERY_MODE"], "live")
        self.assertEqual(policy["senders"][0]["provider"]["type"], "smtp")
        self.assertNotIn("SMTP_AUTH_PASSWORD", runtime)
        self.assertNotIn("password_env", policy["senders"][0]["provider"])

    def test_production_rejects_fixture_domain_even_with_attestation(self):
        with self.assertRaises(module.ConfigurationError):
            module.configure(
                {
                    **self.env,
                    "SENDING_FROM": "identity@relay360.test",
                    "SENDING_VERIFIED_DOMAIN": "relay360.test",
                }
            )

    def test_invalid_private_file_encoding_is_sanitized(self):
        Path(self.env["SMTP_AUTH_PASSWORD_FILE"]).write_bytes(b"private-canary\xff")
        with self.assertRaises(module.ConfigurationError) as error:
            module.configure(self.env)
        self.assertNotIn("canary", str(error.exception))

    def test_blank_and_control_containing_private_files_fail_closed(self):
        for name in ("POSTGRES_PASSWORD", "SMTP_AUTH_USERNAME", "SMTP_AUTH_PASSWORD"):
            path = Path(self.env[name + "_FILE"])
            original = path.read_bytes()
            for value in (
                " " * 30,
                "private-canary\x00" + "x" * 24,
                "private-canary" + "x" * 24 + "\r",
                "private-canary\t" + "x" * 24,
                "private-canary\x7f" + "x" * 24,
            ):
                with self.subTest(name=name, value=repr(value)):
                    path.write_text(value)
                    with self.assertRaises(module.ConfigurationError) as error:
                        module.configure(self.env)
                    self.assertNotIn("canary", str(error.exception))
            path.write_bytes(original)

    def test_valid_private_credential_punctuation_is_preserved(self):
        value = " smtp-punctuation$'\"=:#?@ valid "
        Path(self.env["SMTP_AUTH_PASSWORD_FILE"]).write_text(value + "\n")
        runtime, _ = module.configure(self.env)
        self.assertEqual(runtime["SMTP_AUTH_PASSWORD"], value)

    def test_regular_entrypoint_rejects_nul_without_traceback_or_disclosure(self):
        Path(self.env["SMTP_AUTH_PASSWORD_FILE"]).write_bytes(b"private-canary\x00value")
        result = subprocess.run(
            [sys.executable, str(ROOT / "infra/sending/entrypoint.py")],
            env={**os.environ, **self.env},
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("Sending configuration unavailable", result.stderr)
        self.assertNotIn("Traceback", result.stderr)
        self.assertNotIn("private-canary", result.stdout + result.stderr)

    def test_implicit_tls_is_supported_but_short_service_keys_are_rejected(self):
        _, policy = module.configure(
            {**self.env, "SENDING_SMTP_TLS": "implicit", "SENDING_SMTP_PORT": "465"}
        )
        self.assertEqual(policy["senders"][0]["provider"]["tls"], "implicit")
        Path(self.env["RELAY360_API_KEY_FILE"]).write_text("weak-key")
        with self.assertRaises(module.ConfigurationError):
            module.configure(self.env)


if __name__ == "__main__":
    unittest.main()
