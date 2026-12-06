"""Bounded GHCR release inventory and immutable handoff; never deploys or contacts a registry."""

import argparse
import json
from pathlib import Path
import re


REPOSITORY = "accord360/relay360"
PLATFORM = "linux/amd64"


def components(include_dashboard=False):
    rows = [
        {"name": "sending_api", "image": "ghcr.io/accord360/relay360-sending-api", "file": "apps/api/Dockerfile", "target": "sending", "context": "."},
    ]
    if include_dashboard:
        rows.extend([
            {"name": "api", "image": "ghcr.io/accord360/relay360-api", "file": "apps/api/Dockerfile", "target": "runtime", "context": "."},
            {"name": "web", "image": "ghcr.io/accord360/relay360-web", "file": "apps/web/Dockerfile", "target": "", "context": "."},
        ])
    return rows


def pin(component, image, digest):
    expected = {row["name"]: row["image"] for row in components(True)}
    if component not in expected or image != expected[component]:
        raise ValueError("Unexpected release component/image")
    if not re.fullmatch(r"sha256:[0-9a-f]{64}", digest) or digest == "sha256:" + "0" * 64:
        raise ValueError("A non-placeholder registry digest is required")
    return {component: image + "@" + digest}


def release(commit, pins, output, include_dashboard=False):
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        raise ValueError("Expected a full source commit")
    expected = {row["name"]: row["image"] for row in components(include_dashboard)}
    result = {}
    for path in sorted(pins.glob("*/pin.json")):
        entry = json.loads(path.read_text())
        if not isinstance(entry, dict) or len(entry) != 1:
            raise ValueError("Expected one component per pin artifact")
        for name, reference in entry.items():
            if name not in expected or name in result or not isinstance(reference, str):
                raise ValueError("Unexpected or duplicate release component")
            image, separator, digest = reference.partition("@")
            if not separator:
                raise ValueError("Immutable manifest digest required")
            pin(name, image, digest)
            result[name] = reference
    if set(result) != set(expected):
        raise ValueError("Release is missing a selected image")
    source = {"source_commit": commit, "repository": REPOSITORY, "platform": PLATFORM, "tag": "sha-" + commit}
    output.mkdir(parents=True, exist_ok=True)
    (output / "release.json").write_text(json.dumps(result, sort_keys=True, indent=2) + "\n")
    (output / "source.json").write_text(json.dumps(source, sort_keys=True, indent=2) + "\n")
    summary = ["## Relay360 GHCR release", "", f"Source: `{REPOSITORY}@{commit}` · `{PLATFORM}`", "", "| Component | Immutable image |", "| --- | --- |"]
    summary.extend(f"| {name} | `{ref}` |" for name, ref in sorted(result.items()))
    summary.extend(["", "Download **relay360-release** for release.json and source.json. Infra must pin the digest, not the mutable source tag. No deployment or Argo sync was performed.", ""])
    (output / "summary.md").write_text("\n".join(summary))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    record = commands.add_parser("pin")
    for name in ("component", "image", "digest"):
        record.add_argument("--" + name, required=True)
    record.add_argument("--output", type=Path, required=True)
    combine = commands.add_parser("release")
    combine.add_argument("--commit", required=True)
    combine.add_argument("--pins", type=Path, required=True)
    combine.add_argument("--output", type=Path, required=True)
    combine.add_argument("--include-dashboard", action="store_true")
    args = parser.parse_args()
    if args.command == "pin":
        args.output.write_text(json.dumps(pin(args.component, args.image, args.digest)) + "\n")
    else:
        release(args.commit, args.pins, args.output, args.include_dashboard)


if __name__ == "__main__":
    main()
