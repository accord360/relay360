"""Create development-only sending secrets; never overwrites existing state."""

import argparse
import os
import secrets
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument(
    "--state",
    type=Path,
    default=Path(__file__).resolve().parents[1] / "infra/sending/.local",
)
args = parser.parse_args()
state = args.state.resolve()
state.mkdir(mode=0o700, parents=True, exist_ok=True)
files = {
    "service-key": secrets.token_urlsafe(48),
    "postgres-password": secrets.token_urlsafe(36),
    "smtp-username": "",
    "smtp-password": "",
    "compose.env": f"SENDING_STATE_DIR={state}\nSENDING_SMTP_HOST=capture\nSENDING_SMTP_PORT=1025\nSENDING_SMTP_TLS=none\nSENDING_FROM=identity@relay360.test\nSENDING_VERIFIED_DOMAIN=relay360.test\nSENDING_SENDER_VERIFIED=true\n",
}
if any((state / name).exists() for name in files):
    raise SystemExit(
        "Existing sending state preserved. Use it or choose a fresh private directory."
    )
for name, value in files.items():
    descriptor = os.open(state / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w") as output:
        output.write(value + ("" if name == "compose.env" else "\n"))
print("Development-only sending configuration created. No credentials printed.")
