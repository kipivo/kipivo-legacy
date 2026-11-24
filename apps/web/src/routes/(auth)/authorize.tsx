import { ArrowUpRightIcon } from "@kipivo/ui/icons";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { PageTitle } from "@kipivo/ui/blocks/page";
import {
  nativeAuthorization,
  nativeClients,
  readNativeCode,
  type NativeAuthorization,
} from "@kipivo/auth/native";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import { InitialsAvatar } from "@kipivo/ui/components/initials-avatar";
import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import { requireInstallation } from "@/features/account/install-status";
import { useAccountSession } from "@/features/account/session";

export const Route = createFileRoute("/(auth)/authorize")({
  staticData: { branded: true, lang: "en" },
  beforeLoad: requireInstallation,
  // Keep the raw query for strict validation in the lazy route component.
  validateSearch: (
    input: Record<string, unknown>,
  ): Partial<Record<keyof NativeAuthorization, unknown>> => input,
  head: () => ({
    meta: [{ title: "Authorize an app | Kipivo" }, { name: "referrer", content: "no-referrer" }],
  }),
  headers: () => ({
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Cache-Control": "no-store",
  }),
  component: AuthorizeRoute,
});

function AuthorizeRoute() {
  const request = nativeAuthorization.safeParse(Route.useSearch());
  if (!request.success) {
    return (
      <>
        <p className="mb-4 flex items-center gap-2.5 font-mono text-xs tracking-wide text-muted-foreground">
          <span aria-hidden="true" className="h-px w-6 bg-primary" />
          Device authorization
        </p>
        <PageTitle className="text-[clamp(1.85rem,3.6vw,2.35rem)] leading-[1.08]">
          Invalid sign-in request
        </PageTitle>
        <p
          role="alert"
          className="mt-4 rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm leading-relaxed text-destructive"
        >
          This sign-in request is invalid. Start again from the app.
        </p>
        <Link to="/" className={cn(buttonVariants({ variant: "outline" }), "mt-5 h-10 w-full")}>
          Back to Kipivo
        </Link>
      </>
    );
  }
  return <Authorization key={JSON.stringify(request.data)} request={request.data} />;
}

function Authorization({ request }: { request: NativeAuthorization }) {
  const { session, refresh } = useAccountSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [callback, setCallback] = useState("");
  const { name } = nativeClients[request.client_id];

  async function approve() {
    if (busy || session.status !== "signed-in") return;
    setBusy(true);
    setError("");
    try {
      const response = await authRequest("/native/authorize", {
        body: { ...request, account_id: session.account.id },
      });
      const { callback: url } = await response.json();
      if (typeof url !== "string" || !readNativeCode(url, request))
        throw new Error("Invalid callback");
      setCallback(url);
      window.location.assign(url);
    } catch (cause) {
      const status = authErrorStatus(cause);
      if (status === 401 || status === 409) await refresh();
      setError("Could not authorize the app. Check your account and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-4 flex items-center gap-2.5 font-mono text-xs tracking-wide text-muted-foreground">
        <span aria-hidden="true" className="h-px w-6 bg-primary" />
        Device authorization
      </p>
      <PageTitle className="text-[clamp(1.85rem,3.6vw,2.35rem)] leading-[1.08]">
        Sign in to {name}
      </PageTitle>
      {callback ? (
        <div className="mt-5 grid gap-4">
          <p className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-600/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-400/25 dark:text-emerald-300">
            <span aria-hidden="true" className="size-2 rounded-full bg-emerald-500" />
            Authorization approved
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Return to the app to finish signing in. If the link expires, start again from the app.
          </p>
          <a className={cn(buttonVariants({ size: "lg" }), "h-11 w-full")} href={callback}>
            <span>Open {name}</span>
            <ArrowUpRightIcon strokeWidth={2} aria-hidden="true" className="size-4" />
          </a>
        </div>
      ) : session.status === "signed-out" ? (
        <Navigate to="/sign-in" search={{ authorize: request }} replace />
      ) : session.status === "signed-in" ? (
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
          <p className="text-sm leading-relaxed text-muted-foreground">
            Allow <strong className="font-medium text-foreground">{name}</strong> to sign in with
            this account? Only continue if you started this request in the app.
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
              onClick={() => void approve()}
              disabled={busy}
            >
              {busy ? "Authorizing…" : "Authorize app"}
            </Button>
            <Link
              to="/"
              className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "h-10 w-full")}
            >
              Cancel
            </Link>
          </div>
        </div>
      ) : (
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
      )}
    </>
  );
}
