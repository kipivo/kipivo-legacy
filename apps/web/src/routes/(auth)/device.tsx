import { PageTitle } from "@kipivo/ui/blocks/page";
import { Badge } from "@kipivo/ui/components/badge";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@kipivo/ui/components/field";
import { InitialsAvatar } from "@kipivo/ui/components/initials-avatar";
import { Input } from "@kipivo/ui/components/input";
import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useState, type SubmitEvent } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { requireInstallation } from "@/features/account/install-status";
import { useAccountSession } from "@/features/account/session";

type DeviceVerifyResponse = {
  user_code: string;
  status: "pending" | "approved" | "denied";
  client_id?: string;
  scope?: string;
  resource?: string | string[];
};

const knownClientNames: Record<string, string> = {
  "kipivo-cli": "Kipivo CLI",
};

export const Route = createFileRoute("/(auth)/device")({
  staticData: { branded: true, lang: "en" },
  beforeLoad: requireInstallation,
  validateSearch: (input: Record<string, unknown>): { user_code?: string } => ({
    user_code: typeof input.user_code === "string" ? input.user_code.trim() : undefined,
  }),
  head: () => ({
    meta: [{ title: "Authorize device | Kipivo" }, { name: "referrer", content: "no-referrer" }],
  }),
  headers: () => ({
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Cache-Control": "no-store",
  }),
  component: DeviceRoute,
});

function formatClientName(clientId?: string) {
  if (!clientId) return "Unknown device";
  return knownClientNames[clientId] ?? clientId;
}

function DeviceRoute() {
  const initialCode = Route.useSearch({ select: (query) => query.user_code ?? "" });
  const codeId = useId();
  const { session, refresh } = useAccountSession();
  const [userCode, setUserCode] = useState(initialCode);
  const [details, setDetails] = useState<DeviceVerifyResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<"approved" | "denied" | null>(null);
  const [error, setError] = useState("");

  const lookup = useCallback(
    async (rawCode: string) => {
      const cleaned = rawCode.trim();
      if (!cleaned) return;
      setBusy(true);
      setError("");
      setOutcome(null);
      try {
        const response = await authRequest(`/device?user_code=${encodeURIComponent(cleaned)}`);
        const data = (await response.json()) as DeviceVerifyResponse;
        setDetails(data);
        if (data.status === "approved") setOutcome("approved");
        else if (data.status === "denied") setOutcome("denied");
      } catch (cause) {
        if (authErrorStatus(cause) === 401) await refresh();
        setDetails(null);
        setError("That device code is invalid or has expired. Check the code in your terminal.");
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  useEffect(() => {
    if (session.status === "signed-in" && initialCode) {
      void lookup(initialCode);
    }
  }, [initialCode, lookup, session.status]);

  async function onLookupSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    await lookup(userCode);
  }

  async function respond(decision: "approve" | "deny") {
    if (busy || !details) return;
    setBusy(true);
    setError("");
    try {
      await authRequest(`/device/${decision}`, { body: { userCode: details.user_code } });
      setOutcome(decision === "approve" ? "approved" : "denied");
    } catch (cause) {
      const status = authErrorStatus(cause);
      if (status === 401) await refresh();
      setError(
        status === 403
          ? "This device code is claimed by another account."
          : "Could not complete device authorization. Start again from your device.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (session.status === "signed-out") {
    return (
      <Navigate
        to="/sign-in"
        search={{ next: "/device", ...(initialCode ? { user_code: initialCode } : {}) }}
        replace
      />
    );
  }

  const scopes = (details?.scope ?? "").split(/\s+/).filter(Boolean);
  const clientName = formatClientName(details?.client_id);

  return (
    <>
      <p className="mb-4 flex items-center gap-2.5 font-mono text-xs tracking-wide text-muted-foreground">
        <span aria-hidden="true" className="h-px w-6 bg-primary" />
        Device authorization
      </p>
      <PageTitle className="text-[clamp(1.85rem,3.6vw,2.35rem)] leading-[1.08]">
        {outcome === "approved"
          ? "Device authorized"
          : outcome === "denied"
            ? "Request denied"
            : details
              ? `Authorize ${clientName}`
              : "Connect a device"}
      </PageTitle>

      {session.status !== "signed-in" ? (
        <div className="mt-5 grid gap-3">
          <p
            role="status"
            className="rounded-xl border border-border bg-muted/45 px-4 py-3 text-sm text-muted-foreground"
          >
            {session.status === "loading"
              ? "Checking your account…"
              : "The account service is unavailable. Try again later."}
          </p>
          {session.status === "unavailable" && (
            <Button
              variant="outline"
              size="lg"
              className="h-10 w-full"
              onClick={() => void refresh()}
            >
              Try again
            </Button>
          )}
        </div>
      ) : outcome === "approved" ? (
        <div className="mt-5 grid gap-4">
          <p className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-600/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-400/25 dark:text-emerald-300">
            <span aria-hidden="true" className="size-2 rounded-full bg-emerald-500" />
            Approved for {session.account.email}
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            You can close this tab and return to your terminal or device.
          </p>
          <Link to="/" className={cn(buttonVariants({ variant: "outline" }), "h-10 w-full")}>
            Back to Kipivo
          </Link>
        </div>
      ) : outcome === "denied" ? (
        <div className="mt-5 grid gap-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            The authorization request was denied. No session was granted to the device.
          </p>
          <Link to="/" className={cn(buttonVariants({ variant: "outline" }), "h-10 w-full")}>
            Back to Kipivo
          </Link>
        </div>
      ) : details ? (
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

          <div className="rounded-xl border border-border bg-muted/25 p-3.5 text-sm">
            <p className="text-xs font-medium text-muted-foreground">Verification code</p>
            <p className="mt-1 font-mono text-lg font-semibold tracking-widest text-foreground">
              {details.user_code}
            </p>
            {scopes.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {scopes.map((scope) => (
                  <Badge key={scope} variant="secondary">
                    {scope}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          <p className="text-sm leading-relaxed text-muted-foreground">
            Allow <strong className="font-medium text-foreground">{clientName}</strong> to sign in
            as this account? Only approve if the code matches what is shown on your device.
          </p>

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
              onClick={() => void respond("approve")}
            >
              {busy ? "Authorizing…" : "Approve device"}
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="h-10 w-full"
              disabled={busy}
              onClick={() => void respond("deny")}
            >
              Deny
            </Button>
          </div>
        </div>
      ) : (
        <form className="mt-5 grid gap-4" onSubmit={(event) => void onLookupSubmit(event)}>
          <Field>
            <FieldLabel htmlFor={codeId}>Device code</FieldLabel>
            <Input
              id={codeId}
              value={userCode}
              placeholder="ABCD-1234"
              autoComplete="off"
              spellCheck={false}
              required
              disabled={busy}
              className="h-11 font-mono tracking-wider uppercase"
              onChange={(event) => {
                setUserCode(event.target.value);
                setError("");
              }}
            />
            <FieldDescription>
              Enter the code displayed by `kipivo login` or another connecting device.
            </FieldDescription>
          </Field>
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-destructive/25 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          <Button size="lg" className="h-11 w-full" disabled={busy || !userCode.trim()}>
            {busy ? "Checking code…" : "Continue"}
          </Button>
        </form>
      )}
    </>
  );
}
