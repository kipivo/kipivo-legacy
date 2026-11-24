# Instance administration

After setup, open **Administration** from the account menu or go directly to `/admin`. The page links to the account directory, configuration center, and audit log according to your permissions. Signed-out visitors return to their requested admin page after sign-in.

## Configuration center

Open `/admin/config` to set the account directory page size or configure email delivery. The page requires `settings.manage`. Email settings show whether a Resend API key is configured and let an administrator replace or remove it. The key is encrypted in storage and returned only as a configured status.

## Audit log

Open `/admin/audit` to review account role changes, session revocations, and saved directory and email settings. The page requires `audit.read`. Records start when migration `0006_admin-audit-log` is applied. Each record includes the actor's account ID, the timestamp, and the operation. Role changes include the target account ID and both roles. Session revocations include the target account ID and the number of sessions ended. Directory saves include the page size. Email saves include the delivery and credential configuration status.

Audit records are written in the same database transaction as the successful change. Retry a role request with the same role and the original change remains the only entry. Use the operation filter and page controls to review older records.

## Account directory

On **Manage accounts**, search by name or email and narrow the results by role and email verification status. Select **Search** to apply the filters and start at page one. Select **Clear** to reset all filters.

Select an account name to see its role, email verification status, creation date, linked sign-in methods, and active session count. From the details dialog, select **Sign out all devices** and confirm to end another account's active sessions. The user can sign in again. This action requires `accounts.sessions.revoke` and writes an audit entry when at least one session ends.

When email delivery is enabled, select **Send sign-in link** in the account details and confirm. This action requires `accounts.sign_in_links.send`. Kipivo queues the email to the account's registered address. The link expires after five minutes and can be used once. For an account with an unverified email, redeeming the link verifies the address and clears the existing password, linked providers, and sessions. The audit log records the request and the target account. Another request for the same account can be made after one minute.

### Directory contract

The `admin.accounts.list` procedure and `GET /api/v1/admin/accounts` accept optional `query`, `role` (`member` or `admin`), and `verification` (`verified` or `unverified`). The query is trimmed and accepts up to 128 characters. An empty query skips the text filter. Matching is case-insensitive and treats `%`, `_`, and backslash as literal characters. Pages are ordered by account ID. Pass `nextCursor` with the same filters for the next page. Omitting `limit` uses the configured directory page size.

Directory queries and account details require a session with `accounts.read`. PostgreSQL applies filters before paginating. The database rechecks authorization inside the transaction for role changes and session revocations.

## Verification

Run `bun run kpdev check`, then follow the [database and authentication test instructions](testing.md#database-and-authentication-tests). The auth suite covers RPC and REST, filtered cursors, literal search characters, permission checks, session invalidation and audit records, and the browser account management flow.
