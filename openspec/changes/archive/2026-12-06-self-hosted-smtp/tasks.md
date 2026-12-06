# Tasks

## 1. SMTP adapter
- [x] 1.1 Add SMTP transport and validated configuration, with policy and SMTP protocol tests covering success, permanent rejection, uncertainty, replay, simulation and unsupported requests.
- [x] 1.2 Document configuration and public behavior; verify existing HTTP error contract applies without wire changes.

## 2. Local mail server
- [x] 2.1 Add isolated Postfix, API and PostgreSQL Compose stack and reproducible verifier; prove mailbox content after normal API dispatch without public egress.
- [x] 2.2 Document start, verification and stop commands, and preserve the existing simulation deployment.

## 3. Integration verification
- [x] 3.1 Run format, workspace clippy and tests, disposable database HTTP tests, local Compose verification and strict OpenSpec validation; record results.

## 4. Main Compose consolidation
- [x] 4.1 Consolidate smtp/full profiles in the main file with shared services; verify resolved service sets and default simulation behavior.
- [x] 4.2 Remove redundant SMTP Compose source, update active references and verify real local mailbox delivery from a fresh project using the main file alone, preserving existing resources.

## 5. Root environment correction
- [x] 5.1 Consolidate user-facing settings in root .env/example and remove the SMTP environment source; validate resolved profile/mode/precedence without exposing credentials.
- [x] 5.2 Update verifiers to use resolved root credentials and reject mismatched old instances; syntax-check without starting another stack after the cleanup instruction.
- [x] 5.3 Remove only the 16 verified chat-created containers; confirm unrelated containers and every volume remain intact. Retain prior fresh-build and SMTP verification evidence and document root runtime verification limits.
