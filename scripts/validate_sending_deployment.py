"""Validate the sending-only deployment shape and private startup settings, without sending mail."""

import argparse
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--env-file", type=Path, required=True)
args = parser.parse_args()
spec = importlib.util.spec_from_file_location(
    "sending_entrypoint", ROOT / "infra/sending/entrypoint.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
try:
    result = subprocess.run(
        [
            "docker",
            "compose",
            "--env-file",
            str(args.env_file.resolve()),
            "-f",
            str(ROOT / "infra/sending/compose.yml"),
            "config",
            "--format",
            "json",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    config = json.loads(result.stdout)
    services = config["services"]
    if set(services) != {"sending-db", "sending-api"} or any(
        service.get("ports") for service in services.values()
    ):
        raise module.ConfigurationError("deployment services/private endpoint")
    env = services["sending-api"]["environment"]
    if env["RELAY360_SENDING_ENVIRONMENT"] != "production":
        raise module.ConfigurationError("deployment environment")
    for binding in services["sending-api"]["secrets"]:
        target = binding.get("target", binding["source"])
        if not target.startswith("/"):
            target = "/run/secrets/" + target
        for key, value in list(env.items()):
            if key.endswith("_FILE") and value == target:
                env[key] = config["secrets"][binding["source"]]["file"]
    module.configure(env)
except (
    subprocess.CalledProcessError,
    module.ConfigurationError,
    OSError,
    KeyError,
    ValueError,
):
    print(
        "Deployment validation failed: check required private files, verified sender/domain and authenticated TLS SMTP. No settings or credentials printed.",
        file=sys.stderr,
    )
    sys.exit(1)
print(
    "Deployment shape and private settings valid: durable DB/API only, private endpoint, authenticated TLS SMTP and exact attested sender. No SMTP connection, DNS proof or inbox delivery performed."
)
