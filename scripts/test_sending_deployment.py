"""Exercise the offline deployment validator with fixture files; no daemon or mail."""

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class SendingDeploymentTests(unittest.TestCase):
    def test_validator_accepts_valid_files_and_sanitizes_malformed_credentials(self):
        with tempfile.TemporaryDirectory() as directory:
            state = Path(directory)
            for name, value in (
                ("service-key", "k" * 48),
                ("postgres-password", "p" * 32),
                ("smtp-username", "fixture-user"),
                ("smtp-password", "private-fixture$'\"=:valid"),
            ):
                (state / name).write_text(value + "\n")
                (state / name).chmod(0o600)
            env_file = state / "deployment.env"
            env_file.write_text(
                f"SENDING_STATE_DIR={state}\n"
                "SENDING_SMTP_HOST=smtp.fixture.example.com\n"
                "SENDING_SMTP_PORT=587\n"
                "SENDING_SMTP_TLS=starttls\n"
                "SENDING_FROM=identity@example.com\n"
                "SENDING_VERIFIED_DOMAIN=example.com\n"
                "SENDING_SENDER_VERIFIED=true\n"
            )
            environment = {
                key: value
                for key, value in os.environ.items()
                if not key.startswith(("SENDING_", "COMPOSE_", "RELAY360_"))
            }

            def validate():
                return subprocess.run(
                    [
                        sys.executable,
                        str(ROOT / "scripts/validate_sending_deployment.py"),
                        "--env-file",
                        str(env_file),
                    ],
                    env=environment,
                    capture_output=True,
                    text=True,
                    timeout=30,
                )

            result = validate()
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("No SMTP connection", result.stdout)
            for value in (
                "private-canary\x00value",
                " " * 32,
                "private-canary\tvalue",
                "private-canary-value\r",
                "private-canary\x7fvalue",
                "private-canary\nvalue",
            ):
                with self.subTest(value=repr(value)):
                    (state / "smtp-password").write_text(value)
                    result = validate()
                    self.assertEqual(result.returncode, 1)
                    self.assertIn("Deployment validation failed", result.stderr)
                    self.assertNotIn("Traceback", result.stderr)
                    self.assertNotIn("private-canary", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
