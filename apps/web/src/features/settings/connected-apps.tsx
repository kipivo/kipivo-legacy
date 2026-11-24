import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import { useCallback, useEffect, useState } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { oauthScopeDescription } from "@/features/account/oauth-scope-description";
import { useAccountSession } from "@/features/account/session";

type ConsentRecord = {
  id: string;
  clientId: string;
  scopes: string[];
  updatedAt?: string | null;
  createdAt?: string | null;
};

type EnrichedConsent = ConsentRecord & { clientName?: string };

const displayDate = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

function isConsentRecord(value: unknown): value is ConsentRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.clientId === "string" &&
    Array.isArray(record.scopes)
  );
}

export function ConnectedAppsSettings() {
  const { refresh } = useAccountSession();
  const [consents, setConsents] = useState<EnrichedConsent[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoadFailed(false);
      try {
        const response = await authRequest("/oauth2/get-consents", { signal });
        const data: unknown = await response.json();
        if (signal?.aborted) return;
        const rows = Array.isArray(data) ? data.filter(isConsentRecord) : [];
        const uniqueClientIds = [...new Set(rows.map((row) => row.clientId))];
        const names = new Map<string, string>();
        await Promise.all(
          uniqueClientIds.map(async (clientId) => {
            try {
              const res = await authRequest(
                `/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`,
                { signal },
              );
              const client = (await res.json()) as { client_name?: unknown };
              if (typeof client.client_name === "string" && client.client_name.trim()) {
                names.set(clientId, client.client_name.trim());
              }
            } catch {
              // Fall back to client_id when public metadata is unavailable.
            }
          }),
        );
        if (signal?.aborted) return;
        setConsents(
          rows.map((row) => ({
            ...row,
            clientName: names.get(row.clientId),
          })),
        );
      } catch (cause) {
        if (signal?.aborted) return;
        setLoadFailed(true);
        if (authErrorStatus(cause) === 401) void refresh();
      }
    },
    [refresh],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function revokeConsent(id: string) {
    if (revokingId) return;
    setRevokingId(id);
    setStatus(null);
    try {
      await authRequest("/oauth2/delete-consent", { body: { id } });
      setConsents((current) => (current ? current.filter((item) => item.id !== id) : current));
      setStatus({ kind: "ok", message: "Application access revoked." });
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setStatus({ kind: "error", message: "Could not revoke application access. Try again." });
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="font-medium">Connected applications</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          OAuth and MCP applications you have authorized to access your Kipivo account.
        </p>
      </div>

      {loadFailed ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span role="alert" className="text-destructive">
            Could not load connected applications.
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : consents === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading connected applications…
        </p>
      ) : consents.length === 0 ? (
        <p className="text-sm text-muted-foreground">No connected applications yet.</p>
      ) : (
        <ul aria-label="Connected OAuth applications" className="divide-y rounded-xl border">
          {consents.map((consent) => {
            const timestamp = consent.updatedAt ?? consent.createdAt;
            const parsed = timestamp ? new Date(timestamp) : null;
            const dateText =
              parsed && !Number.isNaN(parsed.getTime()) ? displayDate.format(parsed) : null;
            return (
              <li
                key={consent.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">
                      {consent.clientName ?? consent.clientId}
                    </span>
                    {consent.clientName && (
                      <code className="text-xs text-muted-foreground">{consent.clientId}</code>
                    )}
                  </div>
                  <ul className="grid gap-1.5">
                    {consent.scopes.map((scope) => (
                      <li key={scope} className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="secondary" className="font-mono text-[11px]">
                          {scope}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {oauthScopeDescription(scope)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {dateText && (
                    <span className="text-xs text-muted-foreground">Authorized {dateText}</span>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={revokingId === consent.id}
                  onClick={() => void revokeConsent(consent.id)}
                >
                  {revokingId === consent.id ? "Revoking…" : "Revoke"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {status && (
        <p
          role={status.kind === "error" ? "alert" : "status"}
          className={status.kind === "error" ? "text-sm text-destructive" : "text-sm"}
        >
          {status.message}
        </p>
      )}
    </section>
  );
}
