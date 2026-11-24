import { PageTitle } from "@kipivo/ui/blocks/page";
import { Badge } from "@kipivo/ui/components/badge";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import { InitialsAvatar } from "@kipivo/ui/components/initials-avatar";
import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { requireInstallation } from "@/features/account/install-status";
import { useAccountSession } from "@/features/account/session";

type PublicOAuthClient = {
  client_id: string;
  client_name?: string;
  client_uri?: string;
};

const scopeDescriptions: Record<string, string> = {
  openid: "Verify your Kipivo identity",
  profile: "Read your display name and profile information",
  email: "Read your email address",
  offline_access: "Maintain access while you are away (refresh tokens)",
};

export const Route = createFileRoute("/(auth)/oauth/consent")({
  staticData: { branded: true, lang: "en" },
  beforeLoad: requireInstallation,
  head: () => ({
    meta: [
      { title: "Authorize application | Kipivo" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  headers: () => ({
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Cache-Control": "no-store",
  }),
  component: OAuthConsentRoute,
});

function OAuthConsentRoute() {
  const { session, refresh } = useAccountSession();
  const [rawQuery, setRawQuery] = useState("");
  const [clientId, setClientId] = useState("");
  const [scopes, setScopes] = useState<string[]>([]);
  const [client, setClient] = useState<PublicOAuthClient | null>(null);
  const [loadingClient, setLoadingClient] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const search = window.location.search.replace(/^\?/, "");
    setRawQuery(search);
    const params = new URLSearchParams(search);
    const id = params.get("client_id") ?? "";
    setClientId(id);
    setScopes((params.get("scope") ?? "").split(/\s+/).filter(Boolean));
  }, []);

  useEffect(() => {
    if (session.status === "signed-out" && rawQuery) {
      window.location.assign(`/sign-in?${rawQuery}`);
    }
  }, [rawQuery, session.status]);

  useEffect(() => {
    if (session.status !== "signed-in" || !clientId) {
      setLoadingClient(false);
      return;
    }
    const controller = new AbortController();
    setLoadingClient(true);
    void authRequest(`/oauth2/public-client?client_id=${encodeURIComponent(clientId)}`, {
      signal: controller.signal,
    })
      .then((res) => res.json() as Promise<PublicOAuthClient>)
      .then((data) => {
        if (!controller.signal.aborted) setClient(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setClient({ client_id: clientId });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingClient(false);
      });
    return () => controller.abort();
  }, [clientId, session.status]);

  async function submitConsent(accept: boolean) {
    if (busy || !rawQuery) return;
    setBusy(true);
    setError("");
    try {
      const response = await authRequest("/oauth2/consent", {
        body: { accept, oauth_query: rawQuery },
      });
      const data = (await response.json()) as { url?: unknown };
      if (typeof data.url === "string" && data.url) {
        window.location.assign(data.url);
        return;
      }
      setError("Unexpected authorization response. Start again from the application.");
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setError("Could not process authorization consent. The request may have expired.");
    } finally {
      setBusy(false);
    }
  }

  const displayName = client?.client_name || clientId || "Application";

  if (!rawQuery || !clientId) {
    return (
      <>
        <p className="mb-4 flex items-center gap-2.5 font-mono text-xs tracking-wide text-muted-foreground">
          <span aria-hidden="true" className="h-px w-6 bg-primary" />
          OAuth authorization
        </p>
        <PageTitle className="text-[clamp(1.85rem,3.6vw,2.35rem)] leading-[1.08]">
          Invalid authorization request
        </PageTitle>
        <p
          role="alert"
          className="mt-4 rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm leading-relaxed text-destructive"
        >
          This OAuth authorization link is missing required parameters. Start again from the app.
        </p>
        <Link to="/" className={cn(buttonVariants({ variant: "outline" }), "mt-5 h-10 w-full")}>
          Back to Kipivo
        </Link>
      </>
    );
  }

  return (
    <>
      <p className="mb-4 flex items-center gap-2.5 font-mono text-xs tracking-wide text-muted-foreground">
        <span aria-hidden="true" className="h-px w-6 bg-primary" />
        OAuth authorization
      </p>
      <PageTitle className="text-[clamp(1.85rem,3.6vw,2.35rem)] leading-[1.08]">
        Authorize {displayName}
      </PageTitle>

      {session.status !== "signed-in" || loadingClient ? (
        <p
          role="status"
          className="mt-5 rounded-xl border border-border bg-muted/45 px-4 py-3 text-sm text-muted-foreground"
        >
          {session.status === "unavailable"
            ? "The account service is unavailable. Try again later."
            : "Checking authorization request…"}
        </p>
      ) : (
        <div className="mt-5 grid gap-5">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/45 p-3.5">
            <InitialsAvatar name={session.account.name} />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {session.account.name}
              </p>
              <p className="text-xs break-all text-muted-foreground">{session.account.email}</p>
            </div>
          </div>

          <div className="grid gap-2.5 rounded-xl border border-border bg-muted/25 p-4 text-sm">
            <p className="font-medium text-foreground">
              {displayName} is requesting permission to:
            </p>
            {scopes.length > 0 ? (
              <ul className="grid gap-2">
                {scopes.map((scope) => (
                  <li key={scope} className="flex items-start gap-2">
                    <Badge variant="secondary" className="shrink-0 font-mono text-[11px]">
                      {scope}
                    </Badge>
                    <span className="text-muted-foreground">
                      {scopeDescriptions[scope] ?? `Access scope "${scope}"`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Sign in using your Kipivo account.</p>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              {error}
            </p>
          )}

          <div className="grid gap-2.5">
            <Button
              size="lg"
              className="h-11 w-full"
              disabled={busy}
              onClick={() => void submitConsent(true)}
            >
              {busy ? "Authorizing…" : "Allow access"}
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="h-10 w-full"
              disabled={busy}
              onClick={() => void submitConsent(false)}
            >
              Deny
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
