# Architecture invariants

Cross-boundary constraints enforced by code review and `scripts/check/workspace-lint.ts`. Keep local implementation details in code comments; record only durable cross-package rules here.

## Server vs. client boundaries

- Browser code in `apps/web/src/` (outside `server.ts` and `*.server.ts(x)` files with a side-effect import of `@tanstack/react-start/server-only`) and all code in `packages/client-runtime/src/` must never import Node built-ins (`node:*`), server-only workspace packages (`@kipivo/auth`, `@kipivo/cache`, `@kipivo/core`, `@kipivo/db`, `@kipivo/email`, `@kipivo/orpc`, `@kipivo/secrets`, `@kipivo/storage`), or server-only utilities in `@kipivo/shared` (`job-worker`, `ssrf-safe-fetch`).
- `@kipivo/core` stays free of HTTP, ORM, and storage driver imports. Inject repository and adapter operations via interfaces.

## Cache domain ownership

- HTTP route modules under `apps/api/src/routes/` must not import `@kipivo/cache` or `ioredis` directly.
- All Redis key naming, TTLs, and fallback policies belong in domain runtime modules under `apps/api/src/runtime/`.

## Transactional outbox & side effects

- Never perform external network I/O (email, webhooks, S3 object deletion, provider calls) inside a PostgreSQL transaction.
- Commit domain state changes and durable outbox/background job rows (`auth_email_job`, `pending_file_deletion`, `background_job`) in the same transaction; execute side effects asynchronously in leased workers with `FOR UPDATE SKIP LOCKED` and exponential backoff.

## Outbound HTTP & secrets

- Any server-initiated fetch to a user- or org-configured URL must use `@kipivo/shared/ssrf-safe-fetch` so private, loopback, link-local, and cloud metadata IP ranges are rejected on both initial resolution and every redirect hop.
- Application secrets must be sealed with `@kipivo/secrets` versioned envelope encryption (`v1.<keyId>.<payload>`). Plaintext secrets are never returned from list/read APIs.

## Client runtime & authorization

- Multi-surface client state (connection lifecycle, SSE reconnection, client-side permission gating) belongs in `@kipivo/client-runtime` so Web, Desktop, and Mobile do not diverge.
- Client permission checks exist only for UX gating; the API server remains authoritative for every role, org membership, and OAuth/API-key scope check.
