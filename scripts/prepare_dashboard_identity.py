"""Prepare offline Relay360 OIDC registration/configuration; performs no network or deployment actions."""

import argparse
import json
import os
from pathlib import Path
import re
from urllib.parse import urlsplit

LOGIN_ORIGIN = "https://auth.accord360cloud.com"
REQUIRED_ENDPOINTS = (
    "authorization_endpoint",
    "token_endpoint",
    "jwks_uri",
    "introspection_endpoint",
    "userinfo_endpoint",
)


class PreparationError(Exception):
    """Static diagnostic, never secret contents."""


def https_url(value, *, origin=False):
    if not isinstance(value, str) or re.search(r"[\s\x00-\x1f\x7f]", value):
        raise PreparationError("Use explicit canonical HTTPS URLs.")
    try:
        url = urlsplit(value)
        hostname = url.hostname
        port = url.port
    except ValueError:
        raise PreparationError("Use explicit canonical HTTPS URLs.") from None
    if (
        url.scheme != "https"
        or not hostname
        or url.username
        or url.password
        or url.query
        or url.fragment
        or (port is not None and not 1 <= port <= 65535)
    ):
        raise PreparationError("Use explicit canonical HTTPS URLs.")
    canonical_host = f"[{hostname}]" if ":" in hostname else hostname
    canonical_authority = canonical_host + (
        f":{port}" if port not in (None, 443) else ""
    )
    if url.netloc != canonical_authority:
        raise PreparationError(
            "Use canonical hostnames and omit the default HTTPS port."
        )
    if origin and (url.path or value.endswith("/")):
        raise PreparationError("Supply an origin without a path or trailing slash.")
    return url


def secret_file(path, *, gateway=False):
    try:
        value = Path(path).read_text().removesuffix("\n")
    except (OSError, UnicodeError):
        raise PreparationError(
            "A required private secret file is unreadable."
        ) from None
    if (
        not value
        or value != value.strip()
        or re.search(r"[\r\n\x00]", value)
        or len(value) > 4096
        or (gateway and len(value) < 64)
    ):
        raise PreparationError(
            "Private secrets must be nonblank single-line values; the gateway requires at least 64 characters."
        )
    return value


def prepare(
    *,
    origin,
    issuer,
    discovery,
    client_id=None,
    platform_client_id=None,
    client_secret_file=None,
    gateway_secret_file=None,
):
    https_url(origin, origin=True)
    authority = https_url(issuer)
    if issuer.endswith("/") or discovery.get("issuer") != issuer:
        raise PreparationError(
            "Discovery must confirm the exact issuer; a login host is not an inferred issuer."
        )
    for name in REQUIRED_ENDPOINTS:
        endpoint = https_url(discovery.get(name))
        if endpoint.netloc != authority.netloc:
            raise PreparationError(
                "Discovered endpoints must match the issuer authority supported by the dashboard host."
            )
    for name, required in (
        ("response_types_supported", "code"),
        ("code_challenge_methods_supported", "S256"),
        ("token_endpoint_auth_methods_supported", "client_secret_basic"),
    ):
        if not isinstance(discovery.get(name), list) or required not in discovery[name]:
            raise PreparationError(
                "Discovery must advertise code, S256 and client_secret_basic support."
            )
    registration = dict(
        name="Relay360 dashboard",
        enabled=True,
        token_endpoint_auth_method="client_secret_basic",
        admission="verified_directory_members",
        authorization_code=True,
        refresh_token=False,
        client_credentials=False,
        require_pkce=True,
        require_dpop=False,
        require_organization=False,
        redirect_uris=[origin + "/auth/callback"],
        post_logout_redirect_uris=[origin + "/"],
        oidc_scopes=["openid", "profile", "email"],
        scope_ids=[],
    )
    plan = dict(
        login_origin=LOGIN_ORIGIN,
        issuer=issuer,
        dashboard_origin=origin,
        discovery_url=issuer + "/.well-known/openid-configuration",
        registration=registration,
        local_logout_endpoint=origin + "/auth/logout",
        local_logout_method="POST",
        signed_in_destination=origin + "/dashboard",
        activated=False,
    )
    supplied = (client_id, platform_client_id, client_secret_file, gateway_secret_file)
    files = {
        "registration.json": json.dumps(registration, indent=2) + "\n",
        "plan.json": json.dumps(plan, indent=2) + "\n",
    }
    if any(value is not None for value in supplied):
        if not all(supplied):
            raise PreparationError(
                "Staging requires the Relay360 and platform client ids plus private client/gateway files."
            )
        if (
            any(
                not isinstance(value, str) or re.search(r"[\s\x00-\x1f\x7f]", value)
                for value in (client_id, platform_client_id)
            )
            or client_id == platform_client_id
        ):
            raise PreparationError("Relay360 requires its own distinct client id.")
        secret = secret_file(client_secret_file)
        gateway = secret_file(gateway_secret_file, gateway=True)
        if gateway == secret:
            raise PreparationError(
                "Use independent OIDC and dashboard-gateway secrets."
            )
        # The production overlay reads these as raw env files: no interpolation or shell execution.
        common = {
            "RELAY360_OIDC_ISSUER": issuer,
            "RELAY360_DASHBOARD_GATEWAY_SECRET": gateway,
        }
        web = {
            **common,
            "RELAY360_PUBLIC_ORIGIN": origin,
            "RELAY360_AUTH_ENVIRONMENT": "production",
            "RELAY360_OIDC_CLIENT_ID": client_id,
            "RELAY360_OIDC_CLIENT_SECRET": secret,
        }
        for name, values in (("relay-api.env", common), ("relay-web.env", web)):
            files[name] = "".join(f"{key}={value}\n" for key, value in values.items())
    return files


def write_new(output, files):
    # Exclusive directory creation prevents overwrites, symlink substitution or partial reuse.
    output = Path(output)
    output.mkdir(mode=0o700, parents=True, exist_ok=False)
    for name, value in files.items():
        fd = os.open(output / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as stream:
            stream.write(value)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--origin",
        required=True,
        help="Confirmed Relay360 dashboard HTTPS origin; no default",
    )
    parser.add_argument(
        "--issuer",
        required=True,
        help="Confirmed full issuer; not inferred from the hosted login hostname",
    )
    parser.add_argument(
        "--discovery-file",
        type=Path,
        required=True,
        help="Discovery JSON retrieved and verified by the identity owner",
    )
    parser.add_argument(
        "--output",
        type=Path,
        required=True,
        help="New private output directory; never overwritten",
    )
    parser.add_argument("--client-id")
    parser.add_argument("--platform-client-id")
    parser.add_argument("--client-secret-file", type=Path)
    parser.add_argument("--gateway-secret-file", type=Path)
    args = parser.parse_args()
    try:
        if args.discovery_file.stat().st_size > 1024 * 1024:
            raise PreparationError("Discovery document is too large.")
        discovery = json.loads(args.discovery_file.read_text())
        if not isinstance(discovery, dict):
            raise PreparationError("Discovery must be an object.")
        files = prepare(
            origin=args.origin,
            issuer=args.issuer,
            discovery=discovery,
            client_id=args.client_id,
            platform_client_id=args.platform_client_id,
            client_secret_file=args.client_secret_file,
            gateway_secret_file=args.gateway_secret_file,
        )
        write_new(args.output, files)
    except (PreparationError, OSError, ValueError):
        parser.exit(
            1,
            "Preparation failed: check confirmed discovery, distinct clients, private inputs and a fresh output directory. No values printed.\n",
        )
    print(
        "Prepared offline files only. No client was registered, service started or configuration activated."
    )


if __name__ == "__main__":
    main()
