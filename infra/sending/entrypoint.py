"""Fail-closed sending-only bootstrap. Never prints secret/configuration values."""

import ipaddress
import json
import os
from pathlib import Path
import re
import sys
from urllib.parse import quote


class ConfigurationError(Exception):
    """Sanitized startup failure; values never enter diagnostics."""


def required(env, name):
    value = env.get(name, "")
    if not value or value != value.strip():
        raise ConfigurationError(name)
    return value


def secret(env, name):
    try:
        value = (
            Path(required(env, name + "_FILE"))
            .read_bytes()
            .decode("utf-8")
            .removesuffix("\n")
        )
    except (OSError, UnicodeError):
        raise ConfigurationError(name + "_FILE") from None
    if (
        not value.strip()
        or re.search(r"[\x00-\x1f\x7f]", value)
        or len(value) > 4096
    ):
        raise ConfigurationError(name + "_FILE")
    return value


def configure(env):
    """Produce a restrictive exact-sender policy and runtime-only secret environment."""
    local = env.get("RELAY360_SENDING_ENVIRONMENT") == "local"
    if not local and env.get("RELAY360_SENDING_ENVIRONMENT") != "production":
        raise ConfigurationError("RELAY360_SENDING_ENVIRONMENT")
    key = secret(env, "RELAY360_API_KEY")
    if not re.fullmatch(r"[A-Za-z0-9._~-]{32,256}", key):
        raise ConfigurationError("RELAY360_API_KEY_FILE")
    password = secret(env, "POSTGRES_PASSWORD")
    if len(password) < 24:
        raise ConfigurationError("POSTGRES_PASSWORD_FILE")
    host = required(env, "SENDING_SMTP_HOST")
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.:-]{0,252}", host):
        raise ConfigurationError("SENDING_SMTP_HOST")
    sender = required(env, "SENDING_FROM")
    domain = required(env, "SENDING_VERIFIED_DOMAIN")
    if (
        not re.fullmatch(r"[A-Za-z0-9._+-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", sender)
        or sender.rsplit("@", 1)[1] != domain
        or "." not in domain
    ):
        raise ConfigurationError("SENDING_FROM/SENDING_VERIFIED_DOMAIN")
    if env.get("SENDING_SENDER_VERIFIED") != "true":
        raise ConfigurationError("SENDING_SENDER_VERIFIED")
    security = required(env, "SENDING_SMTP_TLS")
    if security not in ("starttls", "implicit") and not (local and security == "none"):
        raise ConfigurationError("SENDING_SMTP_TLS")
    if not local and (
        domain.endswith((".test", ".invalid", ".localhost"))
        or host in ("capture", "localhost")
    ):
        raise ConfigurationError("production sender/SMTP host")
    try:
        if not local and ipaddress.ip_address(host).is_loopback():
            raise ConfigurationError("production SMTP host")
    except ValueError:
        pass
    try:
        port = int(required(env, "SENDING_SMTP_PORT"))
    except ValueError:
        raise ConfigurationError("SENDING_SMTP_PORT") from None
    if not 1 <= port <= 65535:
        raise ConfigurationError("SENDING_SMTP_PORT")
    runtime = {
        name: value
        for name, value in env.items()
        if not name.startswith(("RELAY360_", "SMTP_"))
    }
    runtime.update(
        RELAY360_BIND="0.0.0.0:8080",
        RELAY360_API_KEY=key,
        RELAY360_TENANT="auth360-identity",
        RELAY360_DELIVERY_MODE="live",
        RELAY360_UNSUBSCRIBE_ORIGIN=env.get("RELAY360_UNSUBSCRIBE_ORIGIN", ""),
        RELAY360_ENABLE_SMS="false",
        RELAY360_ENABLE_WHATSAPP="false",
        RELAY360_DATABASE_URL="postgresql://relay360:"
        + quote(password, safe="")
        + "@sending-db:5432/relay360?sslmode=disable",
        RELAY360_DELIVERY_CONFIG="/tmp/relay360-sending-policy.json",
    )
    provider = dict(type="smtp", host=host, port=port, tls=security, **{"from": sender})
    if not local or security != "none":
        runtime["SMTP_AUTH_USERNAME"] = secret(env, "SMTP_AUTH_USERNAME")
        runtime["SMTP_AUTH_PASSWORD"] = secret(env, "SMTP_AUTH_PASSWORD")
        provider.update(
            username_env="SMTP_AUTH_USERNAME", password_env="SMTP_AUTH_PASSWORD"
        )
    policy = {
        "simulation_only": False,
        "senders": [
            {
                "tenant": "auth360-identity",
                "id": "identity-email",
                "verified": True,
                "provider": provider,
            }
        ],
    }
    return runtime, policy


def main():
    try:
        runtime, policy = configure(os.environ)
        command = ["relay360-api"]
        if sys.argv[1:] == ["--healthcheck"]:
            command.append("--healthcheck")
        elif not sys.argv[1:]:
            path = Path(runtime["RELAY360_DELIVERY_CONFIG"])
            path.write_text(json.dumps(policy))
            path.chmod(0o644)
        else:
            raise ConfigurationError("command")
        # Secret files stay root-only; the delivery API runs unprivileged after bootstrap.
        if os.getuid() == 0:
            os.setgroups([])
            os.setgid(65532)
            os.setuid(65532)
        os.execve("/usr/local/bin/relay360-api", command, runtime)
    except (ConfigurationError, OSError):
        print(
            "Sending configuration unavailable; check required private files, verified sender and TLS settings.",
            file=sys.stderr,
        )
        return 1


if __name__ == "__main__":
    sys.exit(main())
