"""Offline deployment preparation boundaries; never talks to production identity."""

import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "prepare_dashboard_identity", ROOT / "scripts/prepare_dashboard_identity.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
ORIGIN = "https://relay.fixture.example.test"
ISSUER = "https://identity.fixture.example.test/directories/shared-fixture"


def discovery():
    return {
        "issuer": ISSUER,
        **{name: ISSUER + "/" + name for name in module.REQUIRED_ENDPOINTS},
        "response_types_supported": ["code"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["client_secret_basic"],
    }


class DashboardPreparationTests(unittest.TestCase):
    def test_registration_uses_verified_routes_and_host_is_not_an_issuer_guess(self):
        files = module.prepare(origin=ORIGIN, issuer=ISSUER, discovery=discovery())
        plan = json.loads(files["plan.json"])
        registration = json.loads(files["registration.json"])
        self.assertEqual(plan["login_origin"], "https://auth.accord360cloud.com")
        self.assertEqual(plan["issuer"], ISSUER)
        self.assertFalse(plan["activated"])
        self.assertEqual(registration["redirect_uris"], [ORIGIN + "/auth/callback"])
        self.assertEqual(registration["post_logout_redirect_uris"], [ORIGIN + "/"])
        self.assertTrue(registration["require_pkce"])
        self.assertFalse(registration["client_credentials"])
        self.assertNotIn("relay-web.env", files)

    def test_discovery_protocol_and_https_must_match_before_any_files(self):
        invalid = [
            dict(discovery(), issuer=module.LOGIN_ORIGIN),
            dict(discovery(), token_endpoint="https://other.example.test/token"),
            dict(discovery(), code_challenge_methods_supported=["plain"]),
            dict(discovery(), token_endpoint_auth_methods_supported=["none"]),
            dict(discovery(), response_types_supported=None),
        ]
        for metadata in invalid:
            with self.subTest(metadata=metadata):
                with self.assertRaises(module.PreparationError):
                    module.prepare(origin=ORIGIN, issuer=ISSUER, discovery=metadata)
        for origin in [
            "http://localhost:3000",
            ORIGIN + "/",
            ORIGIN + "/dashboard",
            ORIGIN + "?query=true",
            "https://RELAY.example.test",
            "https://relay.example.test:443",
        ]:
            with self.assertRaises(module.PreparationError):
                module.prepare(origin=origin, issuer=ISSUER, discovery=discovery())

    def test_partial_credentials_and_shared_client_are_rejected(self):
        for kwargs in [
            dict(client_id="relay-fixture"),
            dict(
                client_id="shared",
                platform_client_id="shared",
                client_secret_file="absent",
                gateway_secret_file="absent",
            ),
        ]:
            with self.assertRaises(module.PreparationError):
                module.prepare(
                    origin=ORIGIN, issuer=ISSUER, discovery=discovery(), **kwargs
                )

    def staged(self, root):
        client, gateway = root / "client", root / "gateway"
        client.write_text("private-fixture$with'quotes=literal\n")
        gateway.write_text("g" * 64 + "\n")
        return module.prepare(
            origin=ORIGIN,
            issuer=ISSUER,
            discovery=discovery(),
            client_id="relay-fixture",
            platform_client_id="platform-fixture",
            client_secret_file=client,
            gateway_secret_file=gateway,
        )

    def test_private_files_are_split_and_existing_state_is_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            files = self.staged(root)
            self.assertNotIn("CLIENT_SECRET", files["relay-api.env"])
            self.assertNotIn("RELAY360_API_KEY", files["relay-web.env"])
            self.assertNotIn("INTERNAL_ORIGIN", files["relay-web.env"])
            output = root / "staged"
            module.write_new(output, files)
            self.assertEqual((output.stat().st_mode & 0o777), 0o700)
            self.assertEqual(((output / "relay-web.env").stat().st_mode & 0o777), 0o600)
            with self.assertRaises(FileExistsError):
                module.write_new(output, files)

    def test_invalid_private_inputs_are_rejected_without_output_or_disclosure(self):
        import sys

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            metadata = root / "discovery.json"
            metadata.write_text(json.dumps(discovery()))
            client, gateway = root / "client", root / "gateway"
            client.write_text("private-fixture-never-print")
            gateway.write_text("short-private-gateway")
            output = root / "must-not-exist"
            result = subprocess.run(
                [
                    sys.executable,
                    str(ROOT / "scripts/prepare_dashboard_identity.py"),
                    "--origin",
                    ORIGIN,
                    "--issuer",
                    ISSUER,
                    "--discovery-file",
                    str(metadata),
                    "--client-id",
                    "relay-fixture",
                    "--platform-client-id",
                    "platform-fixture",
                    "--client-secret-file",
                    str(client),
                    "--gateway-secret-file",
                    str(gateway),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 1)
            self.assertFalse(output.exists())
            self.assertNotIn(client.read_text(), result.stdout + result.stderr)
            self.assertNotIn(gateway.read_text(), result.stdout + result.stderr)
            client.write_text("g" * 64)
            gateway.write_text("g" * 64)
            with self.assertRaises(module.PreparationError):
                module.prepare(
                    origin=ORIGIN,
                    issuer=ISSUER,
                    discovery=discovery(),
                    client_id="relay-fixture",
                    platform_client_id="platform-fixture",
                    client_secret_file=client,
                    gateway_secret_file=gateway,
                )

    def test_compose_fixture_uses_raw_secrets_and_no_local_identity_network(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / "staged"
            module.write_new(output, self.staged(root))
            # Config render only: no daemon call, registration, service start or production credentials.
            import os

            empty = root / "empty.env"
            empty.write_text("")
            environment = {
                key: value
                for key, value in os.environ.items()
                if not key.startswith(
                    (
                        "RELAY360_",
                        "COMPOSE_",
                        "SMTP_",
                        "SENDGRID_",
                        "GUPSHUP_",
                        "TWILIO_",
                    )
                )
            }
            result = subprocess.run(
                [
                    "docker",
                    "compose",
                    "--env-file",
                    str(empty),
                    "-f",
                    str(ROOT / "docker-compose.yml"),
                    "-f",
                    str(ROOT / "docker-compose.dashboard.yml"),
                    "--profile",
                    "full",
                    "config",
                    "--format",
                    "json",
                ],
                env={
                    **environment,
                    "RELAY360_DASHBOARD_API_ENV_FILE": str(output / "relay-api.env"),
                    "RELAY360_DASHBOARD_WEB_ENV_FILE": str(output / "relay-web.env"),
                },
                capture_output=True,
                text=True,
                check=True,
            )
            config = json.loads(result.stdout)
            web = config["services"]["web"]["environment"]
            api = config["services"]["api"]["environment"]
            # Compose escapes $ when serializing a config for reuse; raw file contents remain literal.
            self.assertEqual(
                web["RELAY360_OIDC_CLIENT_SECRET"].replace("$$", "$"),
                "private-fixture$with'quotes=literal",
            )
            self.assertEqual(web["RELAY360_AUTH_ENVIRONMENT"], "production")
            self.assertEqual(api["RELAY360_OIDC_ISSUER"], ISSUER)
            self.assertNotIn("RELAY360_OIDC_CLIENT_SECRET", api)
            self.assertNotIn("RELAY360_OIDC_INTERNAL_ORIGIN", web)
            self.assertNotIn("identity", config.get("networks", {}))
            self.assertNotIn("identity-api", config["services"])


if __name__ == "__main__":
    unittest.main()
