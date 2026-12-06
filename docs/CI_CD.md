# CI, GHCR publication and Infra handoff

Relay360 follows Auth360's manual image-publication boundary: validate application source, publish native Linux/AMD64 application images to GHCR, then hand immutable pins to Accord360 Infra for separate review and manual activation. Nothing in these workflows edits Infra, registers an Argo application, synchronizes a cluster, changes DNS, provisions production secrets or sends real email.

## Validation

`.github/workflows/ci.yml` runs on every pull request, pushes to `main`, merge groups and reusable workflow calls. Its token has only `contents: read`; image builds never push.

| Job | Checks |
| --- | --- |
| Workflow and delivery configuration checks | Pinned actionlint 1.7.12; release inventory/pin assembly tests; sending bootstrap configuration tests; Python compilation; strict OpenSpec validation using 2.1.1 |
| Rust checks and PostgreSQL contracts | Rust 1.98.1, formatting, locked workspace clippy, locked workspace tests with `--include-ignored`; PostgreSQL 17 service, fresh schema per database test |
| Web build, server boundaries and browser workflows | Node 24, `npm ci`, normal TypeScript/Vite build, server/auth/proxy checks, existing Chrome UI suite on its separate fixture server |
| Build and check sending-api/api/web image | The sending, normal API and web Docker targets; native `linux/amd64`; standalone sender authentication/queue/replay/restart/capture-SMTP verifier; default/configured web runtime packaging verifier |

The public HTTP contract is checked by the existing Rust contract tests. CI needs no Auth360 checkout, production provider credential or external inbox. Cross-project real Auth360 signup/recovery and saved-template/Postfix journeys remain separate integration acceptance procedures in `docs/AUTH360_EMAIL.md` and `docs/SAAS.md`. Unit/browser fixtures and captured local SMTP do not prove production deliverability.

Container checks are independent of the running development stack. Build contexts exclude environment/identity/sending secrets and nested `node_modules`, so host-installed dependencies cannot overwrite clean image dependencies. The sending verifier creates and removes only its random disposable Compose project. Browser failure artifacts contain fixture traces only and expire after seven days.

## Controlled publication

`.github/workflows/cd.yml` is **manual `workflow_dispatch` only**. There is no automatic publication on PR, main push, tag, release event or upstream workflow completion. Dispatch must target `main` in `accord360/relay360`. The workflow freezes and checks out the event's full source SHA, runs the same reusable CI for that source, then permits publication through the `ghcr-release` environment. Branch review is an administrator-enforced repository rule, not something workflow YAML can establish by itself.

The default selection is only the standalone transactional sender:

| Release key | Repository | Dockerfile target | Selection |
| --- | --- | --- | --- |
| `sending_api` | `ghcr.io/accord360/relay360-sending-api` | `apps/api/Dockerfile`, **sending** | Always |
| `api` | `ghcr.io/accord360/relay360-api` | `apps/api/Dockerfile`, runtime | Only when `include_dashboard=true` |
| `web` | `ghcr.io/accord360/relay360-web` | `apps/web/Dockerfile`, final stage | Only when `include_dashboard=true` |

The normal API image does not contain the sending initializer and cannot replace `sending_api`. No database, local Postfix, Mailpit, Auth360 or TLS proxy image is published here. Infra's `relay360-postgres` and `relay360-tls-proxy` GHCR mirrors are separate reviewed rollout inputs.

All application images use `linux/amd64`, OCI source/revision labels, provenance and an SBOM. Tags are `sha-<full 40-character source commit>`. There is no moving `latest` or environment tag. SHA tags identify source but can move on a rebuild; only the returned `@sha256:...` manifest reference is an immutable deployment pin. Rebuilding the same source may resolve newer base-image tags, so use the selected run's digest artifact rather than reconstructing a digest from its tag.

Only the publish job receives `packages: write`; login uses its repository-scoped `GITHUB_TOKEN`. Other jobs keep read-only contents permission. Actions are pinned to verified commit SHAs. No Infra token or cluster credentials are required. Partial image publication cannot create the complete release handoff: assembly waits for every selected image and rejects missing, duplicate, foreign or placeholder pins.

## Release artifact interface for Infra

A successful run uploads **`relay360-release`**, containing:

- `release.json`: component keys mapped to immutable GHCR manifest references. The required entry is `sending_api`, whose value is `ghcr.io/accord360/relay360-sending-api@sha256:<actual registry digest>`.
- `source.json`: `source_commit`, `repository` (`accord360/relay360`), `platform` (`linux/amd64`) and the `sha-...` source tag.
- `summary.md`: the source/platform and every image pin; also appended to the release job summary.

Per-image `relay360-pin-sending_api` (and optional `relay360-pin-api`/`relay360-pin-web`) artifacts retain the individual build outputs. A release artifact is evidence of image publication, not production activation or recipient delivery.

The Infra owner should copy the exact `release.json.sending_api` reference into the reviewed `k8s/argocd/workloads/relay360` candidate, replacing its zero-digest placeholder, and retain the source/run evidence. Follow Infra's dev → qa → main review/promotion conventions and its manual registration/preflight/sync requirements. Do not substitute the normal API image. Review the separately mirrored PostgreSQL/TLS-proxy digests and runtime secrets, sender/provider verification, private HTTPS certificate/network and restore/operational gates before activation.

## Repository administrator setup

Before the first authorized release:

1. Merge reviewed workflow/source changes through the normal repository process. Manual workflows become available after their definition is present on the default branch.
2. Protect `main` and workflow changes, require the CI checks above, and retain merge-queue checks if the repository uses a queue.
3. Create/configure the `ghcr-release` environment with required reviewers, prevent self-review as appropriate, and allow deployment branches only `main`. The environment is an image-publication approval gate, not a cluster deployment target. The YAML does not configure or verify these protection rules.
4. Allow this repository to create/write its GHCR packages using `GITHUB_TOKEN`. For existing packages, confirm repository access and Actions policy allow the pinned actions. Review package visibility; provision Infra's separately managed read-only image-pull credentials if packages remain private.
5. After separate authorization, dispatch **CD** on `main`, normally leaving `include_dashboard=false`; review its validation and publication results, then hand the digest artifact to Infra. No workflow has been dispatched as part of this implementation.

## Local checks and limits

Use `python3 scripts/test_release_images.py`, `python3 scripts/test_sending_config.py`, actionlint, strict OpenSpec validation and the normal Rust/web commands. Enable database tests only with `RELAY360_TEST_DATABASE_URL` pointing at a disposable PostgreSQL database. `python3 scripts/verify_sending.py` and `python3 scripts/verify_web_image.py` exercise Docker runtime checks without modifying existing services.

Local verification on an ARM64 Docker host checks the same Docker targets and smoke paths on `linux/arm64`; it is not proof of native AMD64 execution, hosted Actions permission/environment behavior, GHCR authentication/publication, registry provenance/SBOM storage or a real published digest. Those require a separately authorized hosted run. The workflow's Ubuntu x64 runners and explicit `linux/amd64` platform define the intended Infra-compatible release architecture.
