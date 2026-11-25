import { auditAction, type AuditAction, type AuditPage } from "@kipivo/admin/audit";
import { Button } from "@kipivo/ui/components/button";
import { FieldLabel } from "@kipivo/ui/components/field";
import { NativeSelect, NativeSelectOption } from "@kipivo/ui/components/native-select";
import { useEffect, useState } from "react";
import { roleLabel } from "@/features/account/access-labels";
import { accountClient, errorStatus } from "@/features/account/client";
import { WorkspaceLoading } from "@/routes/(app)/-layout/loading";

const actionLabel: Record<AuditAction, string> = {
  "account.role_changed": "Account role changed",
  "account.sessions_revoked": "Account sessions revoked",
  "account.sign_in_link_requested": "Sign-in link requested",
  "settings.directory_saved": "Directory settings saved",
  "settings.email_saved": "Email settings saved",
};
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

type AccessFeedback = { onAccessError(status: number | undefined): void };
type AuditState = { status: "loading" | "failed" } | { status: "ready"; page: AuditPage };

export function AuditLog({ onAccessError }: AccessFeedback) {
  const [action, setAction] = useState<AuditAction>();
  const [revision, setRevision] = useState(0);
  return (
    <section aria-label="Administrator audit records">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1.5">
          <FieldLabel htmlFor="audit-action">Operation</FieldLabel>
          <NativeSelect
            id="audit-action"
            value={action ?? ""}
            onChange={(event) => {
              const result = auditAction.safeParse(event.currentTarget.value);
              setAction(result.success ? result.data : undefined);
            }}
          >
            <NativeSelectOption value="">All operations</NativeSelectOption>
            {auditAction.options.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {actionLabel[value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <Button type="button" variant="outline" onClick={() => setRevision((value) => value + 1)}>
          Refresh
        </Button>
      </div>
      <AuditResults
        key={`${action ?? ""}:${revision}`}
        action={action}
        onAccessError={onAccessError}
      />
    </section>
  );
}

function AuditResults({
  action,
  onAccessError,
}: AccessFeedback & { action: AuditAction | undefined }) {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [state, setState] = useState<AuditState>({ status: "loading" });
  const cursor = cursors.at(-1);

  useEffect(() => {
    const controller = new AbortController();
    void accountClient()
      .then((api) => api.admin.auditLogs.list({ action, cursor }, { signal: controller.signal }))
      .then(
        (page) => {
          if (!controller.signal.aborted) setState({ status: "ready", page });
        },
        (cause: unknown) => {
          if (controller.signal.aborted) return;
          onAccessError(errorStatus(cause));
          setState({ status: "failed" });
        },
      );
    return () => controller.abort();
  }, [action, cursor, onAccessError]);

  function goToPage(next: (string | undefined)[]) {
    setState({ status: "loading" });
    setCursors(next);
  }

  const page = state.status === "ready" ? state.page : undefined;
  const nextCursor = page?.nextCursor;
  return (
    <>
      <div className="rounded-xl border border-border bg-card">
        {state.status === "loading" && (
          <WorkspaceLoading variant="list" label="Loading audit records…" />
        )}
        {state.status === "failed" && (
          <p role="alert" className="p-5 text-sm text-destructive">
            Unable to load audit records. Refresh to try again.
          </p>
        )}
        {page &&
          (page.items.length ? (
            <ol aria-label="Audit entries" className="divide-y divide-border">
              {page.items.map((item) => (
                <AuditEntry key={item.id} item={item} />
              ))}
            </ol>
          ) : (
            <p role="status" className="p-5 text-sm text-muted-foreground">
              No audit records match this filter.
            </p>
          ))}
      </div>
      {(cursors.length > 1 || nextCursor) && (
        <nav aria-label="Audit pages" className="mt-4 flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={cursors.length === 1 || state.status === "loading"}
            onClick={() => goToPage(cursors.slice(0, -1))}
          >
            Previous page
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!nextCursor}
            onClick={() => nextCursor && goToPage([...cursors, nextCursor])}
          >
            Next page
          </Button>
        </nav>
      )}
    </>
  );
}

function AuditEntry({ item }: { item: AuditPage["items"][number] }) {
  const { event } = item;
  const target =
    "targetId" in event
      ? item.targetName
        ? `${item.targetName} (${event.targetId})`
        : event.targetId
      : undefined;
  return (
    <li className="px-4 py-3.5 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold">{actionLabel[event.action]}</h2>
        <time dateTime={item.createdAt} className="text-xs tabular-nums text-muted-foreground">
          {dateFormat.format(new Date(item.createdAt))}
        </time>
      </div>
      <p className="mt-1 text-sm wrap-anywhere text-muted-foreground">
        By {item.actorName || item.actorId}
        {item.actorName && ` (${item.actorId})`}
      </p>
      <p className="mt-1 text-sm wrap-anywhere">
        {event.action === "account.role_changed" &&
          `${target}: ${roleLabel[event.before]} → ${roleLabel[event.after]}`}
        {event.action === "account.sessions_revoked" &&
          `${target}: ${event.count} ${event.count === 1 ? "session" : "sessions"} signed out`}
        {event.action === "account.sign_in_link_requested" && target}
        {event.action === "settings.directory_saved" && `${event.pageSize} accounts per page`}
        {event.action === "settings.email_saved" &&
          `Delivery ${event.enabled ? "enabled" : "disabled"}. API key ${event.hasApiKey ? "configured" : "absent"}.`}
      </p>
    </li>
  );
}
