import { mcpScopes, oauthIdentityScopes } from "@kipivo/auth/oauth-scopes";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@kipivo/ui/components/field";
import { Input } from "@kipivo/ui/components/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kipivo/ui/components/select";
import { useCallback, useEffect, useId, useState, type SubmitEvent } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";

type OAuthClientRecord = {
  client_id: string;
  client_name?: string;
  redirect_uris?: string[];
  scope?: string;
  token_endpoint_auth_method?: string;
  disabled?: boolean;
};

type CreatedClientSecret = {
  client_id: string;
  client_secret?: string;
  client_name?: string;
};

const defaultScopes = oauthIdentityScopes.join(" ");

function isOAuthClientRecord(value: unknown): value is OAuthClientRecord {
  return Boolean(
    value &&
    typeof value === "object" &&
    typeof (value as { client_id?: unknown }).client_id === "string",
  );
}

export function OAuthClientsSection() {
  const id = useId();
  const { refresh } = useAccountSession();
  const [clients, setClients] = useState<OAuthClientRecord[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [clientName, setClientName] = useState("");
  const [redirectUris, setRedirectUris] = useState("");
  const [scope, setScope] = useState(defaultScopes);
  const [editing, setEditing] = useState<{ id: string; scope: string } | null>(null);
  const [scopeError, setScopeError] = useState(false);
  const [savingScope, setSavingScope] = useState(false);
  const [authMethod, setAuthMethod] = useState<"none" | "client_secret_basic">("none");
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedClientSecret | null>(null);
  const [copiedField, setCopiedField] = useState<"id" | "secret" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoadFailed(false);
      try {
        const response = await authRequest("/oauth2/get-clients", { signal });
        const data: unknown = await response.json();
        if (signal?.aborted) return;
        setClients(Array.isArray(data) ? data.filter(isOAuthClientRecord) : []);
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

  async function createClient(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const uris = redirectUris
      .split(/[\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!uris.length) {
      setError("Enter at least one valid redirect URI.");
      return;
    }
    setBusy(true);
    setError(null);
    setCreated(null);
    try {
      const response = await authRequest("/oauth2/create-client", {
        body: {
          ...(clientName.trim() ? { client_name: clientName.trim() } : {}),
          redirect_uris: uris,
          scope: scope.trim() || defaultScopes,
          token_endpoint_auth_method: authMethod,
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        },
      });
      const data = (await response.json()) as CreatedClientSecret;
      if (typeof data.client_id === "string") {
        setCreated(data);
        setClientName("");
        setRedirectUris("");
        await load();
      }
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setError("Could not register OAuth client. Check that all redirect URIs are valid URLs.");
    } finally {
      setBusy(false);
    }
  }

  async function saveScopes(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || savingScope || !editing.scope.trim()) return;
    setSavingScope(true);
    setScopeError(false);
    try {
      const response = await authRequest("/oauth2/update-client", {
        body: { client_id: editing.id, update: { scope: editing.scope.trim() } },
      });
      const client: unknown = await response.json();
      if (!isOAuthClientRecord(client)) throw new Error("Invalid OAuth client response");
      setClients(
        (current) =>
          current?.map((row) => (row.client_id === client.client_id ? client : row)) ?? null,
      );
      setEditing(null);
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setScopeError(true);
    } finally {
      setSavingScope(false);
    }
  }

  async function deleteClient(clientId: string) {
    if (deletingId) return;
    setDeletingId(clientId);
    setError(null);
    try {
      await authRequest("/oauth2/delete-client", { body: { client_id: clientId } });
      setClients((current) =>
        current ? current.filter((item) => item.client_id !== clientId) : current,
      );
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setError("Could not delete OAuth client. Try again.");
    } finally {
      setDeletingId(null);
    }
  }

  async function copy(field: "id" | "secret", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
    } catch {
      setCopiedField(null);
    }
  }

  return (
    <section className="grid gap-6 py-8 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] md:gap-10">
      <div>
        <h2 className="text-base font-semibold tracking-tight">OAuth 2.1 &amp; MCP clients</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          Register OAuth 2.1 and MCP clients that authenticate users through Kipivo and access
          protected endpoints such as <code className="font-mono text-xs">/mcp</code>.
        </p>
      </div>

      <div className="flex max-w-xl flex-col gap-6">
        {created && (
          <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">
                Client registered{created.client_name ? `: ${created.client_name}` : ""}
              </p>
              <Button type="button" size="sm" variant="ghost" onClick={() => setCreated(null)}>
                Dismiss
              </Button>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
                <div className="min-w-0">
                  <span className="block text-xs text-muted-foreground">Client ID</span>
                  <code className="block truncate font-mono text-xs">{created.client_id}</code>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void copy("id", created.client_id)}
                >
                  {copiedField === "id" ? "Copied" : "Copy"}
                </Button>
              </div>
              {created.client_secret && (
                <div className="flex items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
                  <div className="min-w-0">
                    <span className="block text-xs text-muted-foreground">
                      Client secret (shown once)
                    </span>
                    <code className="block truncate font-mono text-xs">
                      {created.client_secret}
                    </code>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void copy("secret", created.client_secret ?? "")}
                  >
                    {copiedField === "secret" ? "Copied" : "Copy"}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        <form className="flex flex-col gap-4" onSubmit={(event) => void createClient(event)}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Client name</FieldLabel>
              <Input
                id={`${id}-name`}
                value={clientName}
                placeholder="Cursor MCP"
                maxLength={128}
                disabled={busy}
                onChange={(event) => setClientName(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${id}-redirects`}>Redirect URIs</FieldLabel>
              <Input
                id={`${id}-redirects`}
                value={redirectUris}
                placeholder="http://127.0.0.1:8787/callback"
                required
                disabled={busy}
                onChange={(event) => {
                  setRedirectUris(event.target.value);
                  setError(null);
                }}
              />
              <FieldDescription>
                Comma-separated callback URLs allowed for authorization code redirects.
              </FieldDescription>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${id}-scope`}>Allowed scopes</FieldLabel>
                <Input
                  id={`${id}-scope`}
                  value={scope}
                  disabled={busy}
                  onChange={(event) => setScope(event.target.value)}
                />
                <FieldDescription>
                  MCP scopes: {Object.values(mcpScopes).join(", ")}.
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${id}-method`}>Client type</FieldLabel>
                <Select
                  value={authMethod}
                  onValueChange={(value) => {
                    if (value === "none" || value === "client_secret_basic") setAuthMethod(value);
                  }}
                >
                  <SelectTrigger id={`${id}-method`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="none">Public (PKCE, no secret)</SelectItem>
                      <SelectItem value="client_secret_basic">Confidential (secret)</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldGroup>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={busy || !redirectUris.trim()}>
              {busy ? "Registering…" : "Register OAuth client"}
            </Button>
            {error && (
              <span role="alert" className="text-sm text-destructive">
                {error}
              </span>
            )}
          </div>
        </form>

        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Registered clients</h3>
          {loadFailed ? (
            <div className="flex items-center gap-3 text-sm">
              <span role="alert" className="text-destructive">
                Could not load OAuth clients.
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
                Retry
              </Button>
            </div>
          ) : clients === null ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading OAuth clients…
            </p>
          ) : clients.length === 0 ? (
            <p className="text-sm text-muted-foreground">No OAuth clients registered yet.</p>
          ) : (
            <ul aria-label="Registered OAuth clients" className="divide-y rounded-xl border">
              {clients.map((client) => (
                <li
                  key={client.client_id}
                  className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">
                        {client.client_name || "Unnamed client"}
                      </span>
                      <Badge variant="outline">
                        {client.token_endpoint_auth_method === "none" ? "Public" : "Confidential"}
                      </Badge>
                    </div>
                    <code className="truncate font-mono text-xs text-muted-foreground">
                      {client.client_id}
                    </code>
                    {client.redirect_uris?.length ? (
                      <span className="truncate text-xs text-muted-foreground">
                        {client.redirect_uris.join(", ")}
                      </span>
                    ) : null}
                    <span className="text-xs text-muted-foreground">
                      {client.scope || defaultScopes}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingScope || deletingId === client.client_id}
                    onClick={() => {
                      setScopeError(false);
                      setEditing({ id: client.client_id, scope: client.scope || defaultScopes });
                    }}
                  >
                    Edit scopes
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingScope || deletingId === client.client_id}
                    onClick={() => void deleteClient(client.client_id)}
                  >
                    {deletingId === client.client_id ? "Deleting…" : "Delete"}
                  </Button>
                  {editing?.id === client.client_id && (
                    <form
                      className="grid w-full gap-2"
                      onSubmit={(event) => void saveScopes(event)}
                    >
                      <Field>
                        <FieldLabel htmlFor={`${id}-edit-scope`}>
                          Allowed scopes for {client.client_name || client.client_id}
                        </FieldLabel>
                        <Input
                          id={`${id}-edit-scope`}
                          value={editing.scope}
                          required
                          disabled={savingScope}
                          onChange={(event) =>
                            setEditing({ id: editing.id, scope: event.target.value })
                          }
                        />
                        <FieldDescription>
                          Users still need to authorize new permissions.
                        </FieldDescription>
                      </Field>
                      {scopeError && (
                        <p role="alert" className="text-destructive">
                          Could not save OAuth client scopes.
                        </p>
                      )}
                      <div className="flex gap-2">
                        <Button
                          type="submit"
                          size="sm"
                          disabled={savingScope || !editing.scope.trim()}
                        >
                          Save scopes
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={savingScope}
                          onClick={() => setEditing(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
