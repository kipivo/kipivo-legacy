# Public API

Kipivo exposes typed RPC under `/rpc` and REST under `/api/v1`. Better Auth handles authentication at `/api/auth` and the typed client reads the session over RPC. Use the same Web origin for both transports. The OpenAPI document at `/api/openapi.json` includes REST schemas, error responses, and session cookie requirements.

The Web client and API use the oRPC v2 protocol. Both builds track the public contract. Changes confined to server procedures trigger the API build. Error responses carry the error code in the body and the status in the HTTP response.

## Route access

| API route                                        | RPC procedure                                                     | Session           | Additional requirement                                                                                                                                                                      |
| ------------------------------------------------ | ----------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /healthz`, `GET /readyz`                    | —                                                                 | None              | Liveness and database readiness respectively; `503` on `/readyz` is not an authentication decision.                                                                                         |
| `GET /metrics`                                   | —                                                                 | Monitoring bearer | Private API listener only. See [runtime metrics](telemetry.md#runtime-metrics).                                                                                                             |
| `GET /api/openapi.json`                          | —                                                                 | None              | REST API documentation.                                                                                                                                                                     |
| `GET /api/v1/system/ping`                        | `system.ping`                                                     | None              | No session lookup.                                                                                                                                                                          |
| `GET`, `POST /api/auth/*`                        | —                                                                 | Endpoint-specific | Better Auth handles cookies, sessions and origin checks. Sign-up is blocked until installation closes; sign-in accepts anonymous requests; get-session returns `null` when signed out.      |
| `POST /mcp`                                      | —                                                                 | OAuth bearer      | Lists and executes only tools and resources covered by the [granted MCP scopes](auth.md#cli-device-authorization-and-oauth-21--mcp-provider).                                               |
| `GET /api/auth/devices`                          | —                                                                 | Cookie            | Lists the signed-in account's active devices with the current session first.                                                                                                                |
| `POST /api/auth/devices/revoke`                  | —                                                                 | Recent login      | Trusted Web Origin and matching current session ID. Ends one or all other devices for the signed-in account. See [device management](auth.md#device-management).                            |
| `POST /api/auth/native/authorize`                | —                                                                 | Required          | Trusted Web Origin, matching displayed account, and a registered native client with an S256 challenge. See [native sign-in](auth.md#system-browser-sign-in-for-desktop-and-expo).           |
| `POST /api/auth/native/exchange`                 | —                                                                 | None              | Native HTTP client with a one-time authorization code and matching client ID / PKCE verifier. Issues an independent session cookie.                                                         |
| `POST /api/auth/webhooks/github`                 | —                                                                 | None              | Valid GitHub signature. Receives configured GitHub App revocation deliveries.                                                                                                               |
| `GET /api/auth/github-authorization`             | —                                                                 | Required          | Reports whether the signed-in user needs to reauthorize GitHub.                                                                                                                             |
| `GET /api/v1/accounts/me`                        | `accounts.me.get`                                                 | Cookie or JWT     | Returns the current account. JWTs receive the `account.read` permission.                                                                                                                    |
| `POST /api/v1/auth/token`                        | `auth.token.exchange`                                             | API key           | Send `Authorization: ApiKey <key>` to get a short-lived JWT.                                                                                                                                |
| `GET`, `POST /api/v1/accounts/me/api-keys`       | `accounts.me.apiKeys.list`, `accounts.me.apiKeys.create`          | Cookie            | Lists the owner's keys or creates one. Creation requires trusted `Origin`.                                                                                                                  |
| `DELETE /api/v1/accounts/me/api-keys/{id}`       | `accounts.me.apiKeys.revoke`                                      | Cookie            | Revokes an owned key and requires trusted `Origin`.                                                                                                                                         |
| `GET`, `PUT /api/v1/accounts/{id}/board`         | `accounts.board.get`, `accounts.board.update`                     | Required          | Session owner only. Writes require trusted `Origin` and the current revision. A stale write returns `409`.                                                                                  |
| `GET`, `PUT /api/v1/orgs/{orgId}/board`          | `orgs.board.get`, `orgs.board.update`                             | Required          | See the [team board contract](#team-board).                                                                                                                                                 |
| `GET /api/v1/accounts/{id}/board/watch`          | `accounts.board.watch`                                            | Required          | Board owner. Compares the supplied `revision` with the current personal board revision.                                                                                                     |
| `GET /api/v1/orgs/{orgId}/board/watch`           | `orgs.board.watch`                                                | Required          | Current team member with board read access.                                                                                                                                                 |
| `GET /api/v1/setup`                              | `setup.get`                                                       | None              | Returns whether installation is open.                                                                                                                                                       |
| `POST /api/v1/setup`                             | `setup.create`                                                    | None              | Trusted `Origin`, empty installation, and open setup. Creates the first administrator.                                                                                                      |
| `GET /api/v1/admin/accounts`                     | `admin.accounts.list`                                             | Required          | `accounts.read`. Accepts `query`, `role`, and `verification` filters. See [directory contract](admin.md#directory-contract).                                                                |
| `GET /api/v1/admin/accounts/{id}`                | `admin.accounts.get`                                              | Required          | `accounts.read`. Returns the account's verification status, creation time, sign-in methods, and active session count.                                                                       |
| `PUT /api/v1/admin/accounts/{id}/role`           | `admin.accounts.role.update`                                      | Required          | Trusted `Origin`, `accounts.roles.update` (currently admin only), and a target other than the caller.                                                                                       |
| `DELETE /api/v1/admin/accounts/{id}/sessions`    | `admin.accounts.sessions.revoke`                                  | Required          | Trusted `Origin`, `accounts.sessions.revoke`, and a target other than the caller. Returns the number of active sessions ended as `revoked`.                                                 |
| `POST /api/v1/admin/accounts/{id}/sign-in-links` | `admin.accounts.signInLinks.create`                               | Required          | Trusted `Origin`, `accounts.sign_in_links.send`, and enabled email delivery. Returns `{ "accepted": true }` when queued. Repeat requests for the same account within a minute return `429`. |
| `GET`, `PUT /api/v1/accounts/me/settings`        | `accounts.me.settings.get`, `accounts.me.settings.update`         | Required          | Session owner only; writes require trusted `Origin`. Accepts only `menuLabel` (`name` or `email`).                                                                                          |
| `GET`, `PUT /api/v1/admin/settings/directory`    | `admin.settings.directory.get`, `admin.settings.directory.update` | Required          | `settings.manage`; writes require trusted `Origin`. Accepts only `pageSize` (1–100).                                                                                                        |
| `GET`, `PUT /api/v1/admin/settings/email`        | `admin.settings.email.get`, `admin.settings.email.update`         | Required          | `settings.manage`. Writes require trusted `Origin`. Responses expose `enabled`, `from`, and `hasApiKey`.                                                                                    |
| `GET /api/v1/admin/audit-logs`                   | `admin.auditLogs.list`                                            | Required          | `audit.read`. Returns the newest entries first. Optional `action`, `cursor`, and `limit` (1–50). Apply the same filter when using `nextCursor`.                                             |

For email settings, omitting `apiKey` preserves the stored key. A string replaces it, and `null` removes it when delivery is disabled. See [email sign-in and recovery](auth.md#email-sign-in-and-password-recovery).

A new personal board starts at revision `0` with no tasks. Send the current `revision` and the complete `tasks` array when saving. The API returns the saved tasks and the next revision. After a conflict, read the current board before trying the edit again.

For either board, pass the last loaded revision as `?revision=7` to the watch endpoint. It returns `{ changed, retryAfterMs }`. When `changed` is true, fetch the current board using its regular GET endpoint. Wait at least `retryAfterMs` before starting the next watch. Requests are cancellable. The API can hold a request for up to six seconds while waiting for a Redis notification. Clients also work with an instance that checks PostgreSQL on a 15-second polling schedule.

### Team board

Board reads, watches and updates require a signed-in member of the requested organization. A missing organization or missing membership returns `404`. Writes require a trusted `Origin` and the current `revision`. A stale revision returns `409`. The payload follows the personal board shape and the first save advances revision `0` to `1`.

### Personal files

The file endpoints require an active Web session. Upload and delete also require a trusted `Origin`. Each endpoint is scoped to the signed-in account. Configure [object storage](resources.md) to enable the file space.

| Endpoint                             | Procedure      | Notes                                                                                                                                                                                          |
| ------------------------------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/files`                  | `files.list`   | Returns up to 100 files, newest first, with the signed-in account’s quota.                                                                                                                     |
| `POST /api/v1/files?name=<filename>` |                | Send raw contents with `Content-Type: application/octet-stream` and a URL-encoded name. Returns metadata with `201`, `413` for files over 25 MiB, or `409` when the upload would exceed quota. |
| `GET /api/v1/files/{id}/content`     |                | Streams the file as an attachment with its original filename.                                                                                                                                  |
| `DELETE /api/v1/files/{id}`          | `files.delete` | Removes the file from the account and frees its quota immediately. The API queues deletion of the stored object. Returns `{ "deleted": true }`.                                                |

Download and delete return `404` for a missing file or one owned by another account.

The list response includes `quota: { usedBytes, reservedBytes, limitBytes }`. Usage covers all saved files, including files outside the response’s 100-row limit. In-progress uploads temporarily reserve space. If `usedBytes + reservedBytes + upload size` would exceed `limitBytes`, the upload returns `409` with `code: "FILE_QUOTA_EXCEEDED"`. The default quota is 1 GiB per account. Existing files remain accessible if an administrator lowers the limit below usage.

### Personal API keys

Open **Personal settings → Security → API keys** to create a key for a script. Copy it when it appears and store it as a secret. Kipivo stores a digest, a name, and the last four characters. Keys expire after 90 days.

Exchange the key with `POST /api/v1/auth/token` and `Authorization: ApiKey <key>`. The response contains `access_token`, `token_type` (`Bearer`), and `expires_in` in seconds. Send `Authorization: Bearer <access_token>` to `GET /api/v1/accounts/me`. Tokens last up to five minutes. The token's issuer, audience, purpose, expiry, and signing algorithm are checked on use. [JWT best practices](https://www.rfc-editor.org/rfc/rfc8725.html#section-3)

Revoking a key blocks new exchanges and invalidates JWTs already issued from that key. When an unverified address is verified, keys issued before verification become inactive. The allowed operation is account profile read. The administration and key-management endpoints require a Web session, and key writes require a trusted Origin.

### Authentication and session reads

Web forms call the [Better Auth endpoints](auth.md#authentication-endpoints) at `/api/auth/*` for sign-in, registration, sign-out, email codes, password recovery, and native authorization. OAuth and magic-link callbacks are served under the same prefix.

While the first administrator is waiting to be created, email registration and social sign-in return `409 INSTALLATION_REQUIRED`. The Web form links to `/setup` when it receives this code.

`api.auth.session.get({ includeAccount: true })` calls `POST /rpc/auth/session/get` with the current session cookie. The API reads it through `auth.api.getSession({ headers, returnHeaders: true })` and Hono forwards each `Set-Cookie` header. The procedure returns `null` for a guest, or the public user and session fields plus the account, permissions, and personal settings when requested.

Browser auth writes use JSON. Hono validates a supplied Origin against the configured exact Web origins. Provider callbacks reach Better Auth for protocol-specific validation, and native code exchange has its own client rules. Better Auth handles its endpoint checks, cookies, and rate limits. See [Web origins and shared sessions](auth.md#web-origins-and-shared-sessions).

Hono limits explicit RPC session reads to 100 requests per 10 seconds per client address, per API process. A limited read returns `429 TOO_MANY_REQUESTS` with `Retry-After` before it consults Better Auth. IPv6 clients share a bucket by `/64`, and IPv4-mapped IPv6 addresses share the corresponding IPv4 bucket.

Direct deployments use the socket peer. Set `API_TRUST_PROXY=true` only on a private API whose ingress replaces `X-Real-IP` with a verified client address. Railway supplies that header through its edge. For self-hosting, an ingress can instead strip `X-Real-IP` and replace `X-Forwarded-For` with one verified client address. The Web proxy passes these headers through, so restrict access to the Web proxy to that trusted ingress as well. A malformed `X-Real-IP` or a multi-address `X-Forwarded-For` falls back to the socket peer.

Public operations declare their access rules in the contract. Protected reads and writes share the signed-in middleware across RPC and REST. A protected write also requires a trusted Origin. Protected operations read the actor with session refresh disabled. Both session modes forward any `Set-Cookie` and `Retry-After` produced by Better Auth.

For a protected procedure, missing auth configuration returns `503`; no valid session returns `401`; a missing or untrusted Origin on a protected write returns `403`. After those checks, core evaluates current permissions, and the database rechecks the role-change rule or one-time setup state in the write transaction. Neither request middleware nor the browser is the authority for those decisions.

The account list accepts a `limit` from 1 to 100, defaulting to the instance directory setting (initially 25). Send the returned `nextCursor` as `cursor` to continue. A `null` cursor marks the final page.

Installation accepts `{ name, email, password }`. A closed installation returns `409 SETUP_CLOSED`. After a lost response, read `setup.get` and sign in if installation finished; never automatically replay the write.

Send `{ "role": "admin" }` or `{ "role": "member" }` to the role endpoint. Role writes require a trusted Web `Origin`. A missing session returns `401`, insufficient privileges return `403`, and an unknown target account returns `404`. See [database and authentication](auth.md) for sign-in and administrator setup.

In browser code, the typed client uses the current origin and the existing session cookie. Use `includeAccount: true` to read the signed-in account, permissions, and personal settings along with the session.

```ts
import { createApiClient } from "@kipivo/orpc/client";

const api = createApiClient(window.location.origin);
const session = await api.auth.session.get({ includeAccount: true });
const account = session?.account;
```

Server-side callers can pass a `headers` callback to forward the current user's session cookie and an optional `fetch` override for the runtime or test harness.
