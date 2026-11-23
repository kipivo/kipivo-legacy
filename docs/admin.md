# Instance administration

After setup, open **Administration** from the account menu or go directly to `/admin`. The page links to the account directory, configuration center, and audit log according to your permissions. Signed-out visitors return to their requested admin page after sign-in.

## Configuration center

Open `/admin/config` to set the account directory page size or configure email delivery. The page requires `settings.manage`. Email settings show whether a Resend API key is configured and let an administrator replace or remove it. The key is encrypted in storage and returned only as a configured status.

## Audit log

Open `/admin/audit` to review account role changes and saved directory and email settings. The page requires `audit.read`. Records start when migration `0006_admin-audit-log` is applied. Each record includes the actor's account ID, the timestamp, and the operation. Role changes include the target account ID and both roles. Directory saves include the page size. Email saves include the delivery and credential configuration status.

Audit records are written in the same database transaction as the successful change. Retry a role request with the same role and the original change remains the only entry. Use the operation filter and page controls to review older records.

## Account directory

On **Manage accounts**, an administrator can search for a teammate by part of their name or email before changing their role. Submit the form to search; **Clear** returns to the unfiltered directory. Draft text is not sent on each keystroke or stored in the page URL. A new search starts on page one.

### Directory contract

The existing `admin.accounts.list` procedure and `GET /api/v1/admin/accounts` accept the same optional `query`. After trimming, at most 128 characters are accepted. An empty query means no filter. Matching is case-insensitive; `%`, `_` and backslash are ordinary characters, not wildcards. Pages remain ordered by account ID. Pass `nextCursor` with the same query for the next page; discard the cursor when changing the filter. Omitting `limit` uses the configured directory page size.

`@kipivo/admin/directory` owns the input and instance settings, not an additional app or privilege level. The API still requires a session; core checks `accounts.read` before asking the database for results. Applying the filter in PostgreSQL before limiting the result avoids downloading an entire directory or searching just the visible page. Role changes retain their separate transactional authorization check.

## Verification

Run `bun run kpdev check`, then follow the [database and authentication test instructions](testing.md#database-and-authentication-tests). The auth suite covers both transports, filtered cursors, literal characters, denial for members, and clearing a search in the browser.
