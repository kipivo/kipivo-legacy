import { PageTitle } from "@kipivo/ui/blocks/page";
import { Badge } from "@kipivo/ui/components/badge";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import { InitialsAvatar } from "@kipivo/ui/components/initials-avatar";
import { cn } from "@kipivo/ui/lib/utils";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { requireInstallation } from "@/features/account/install-status";
import { useAccountSession } from "@/features/account/session";

type InvitationDetails = {
  id: string;
  email: string;
  role: string | null;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  inviterEmail: string;
  status: string;
  expiresAt: string;
};

export const Route = createFileRoute("/(auth)/invitations/$id")({
  staticData: { branded: true, lang: "en" },
  beforeLoad: requireInstallation,
  head: () => ({
    meta: [
      { title: "Organization invitation | Kipivo" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  headers: () => ({
    "Content-Security-Policy": "frame-ancestors 'none'",
    "Cache-Control": "no-store",
  }),
  component: InvitationRoute,
});

function InvitationRoute() {
  const { id } = Route.useParams();
  const { session, refresh } = useAccountSession();
  const [invitation, setInvitation] = useState<InvitationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<"accepted" | "rejected" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (session.status !== "signed-in") return;
    let active = true;
    setLoading(true);
    setError("");
    void authRequest(`/organization/get-invitation?id=${encodeURIComponent(id)}`)
      .then((res) => res.json() as Promise<InvitationDetails>)
      .then((data) => {
        if (!active) return;
        setInvitation(data);
      })
      .catch((cause) => {
        if (!active) return;
        const status = authErrorStatus(cause);
        if (status === 401) void refresh();
        setInvitation(null);
        setError(
          status === 403
            ? "This invitation belongs to a different email address. Sign in with the invited account."
            : "This invitation is invalid, expired, or has already been handled.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, refresh, session.status]);

  if (session.status === "signed-out") {
    return <Navigate to="/sign-in" search={{ next: "/invitations", invitation: id }} replace />;
  }

  async function respond(action: "accept" | "reject") {
    if (busy || !invitation) return;
    setBusy(true);
    setError("");
    try {
      await authRequest(`/organization/${action}-invitation`, {
        body: { invitationId: invitation.id },
      });
      setOutcome(action === "accept" ? "accepted" : "rejected");
    } catch (cause) {
      const status = authErrorStatus(cause);
      if (status === 401) await refresh();
      setError(
        status === 403
          ? "You cannot act on this invitation with the signed-in account."
          : "Could not complete your response. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p className="mb-4 flex items-center gap-2.5 font-mono text-xs tracking-wide text-muted-foreground">
        <span aria-hidden="true" className="h-px w-6 bg-primary" />
        Organization invitation
      </p>
      <PageTitle className="text-[clamp(1.85rem,3.6vw,2.35rem)] leading-[1.08]">
        {outcome === "accepted"
          ? `Joined ${invitation?.organizationName ?? "organization"}`
          : outcome === "rejected"
            ? "Invitation declined"
            : invitation
              ? `Join ${invitation.organizationName}`
              : "Review invitation"}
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
      ) : outcome ? (
        <div className="mt-5 grid gap-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {outcome === "accepted"
              ? `You are now a member of ${invitation?.organizationName}. You can manage your organizations anytime in Personal settings.`
              : "You declined this organization invitation."}
          </p>
          <Link
            to="/settings"
            className={cn(buttonVariants({ variant: "default", size: "lg" }), "h-10 w-full")}
          >
            Open personal settings
          </Link>
        </div>
      ) : loading ? (
        <p
          role="status"
          className="mt-5 rounded-xl border border-border bg-muted/45 px-4 py-3 text-sm text-muted-foreground"
        >
          Loading invitation details…
        </p>
      ) : invitation ? (
        <div className="mt-5 grid gap-4">
          <div className="flex items-center gap-3 rounded-xl border bg-muted/35 px-4 py-3">
            <InitialsAvatar name={session.account.name} />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{session.account.name}</p>
              <p className="truncate text-xs text-muted-foreground">{session.account.email}</p>
            </div>
          </div>

          <div className="grid gap-2 rounded-xl border bg-background px-4 py-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Organization</span>
              <span className="font-medium">{invitation.organizationName}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Invited by</span>
              <span className="truncate font-mono text-xs">{invitation.inviterEmail}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Role</span>
              <Badge variant="secondary">{invitation.role ?? "member"}</Badge>
            </div>
          </div>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-10"
              disabled={busy}
              onClick={() => void respond("reject")}
            >
              Decline
            </Button>
            <Button
              type="button"
              size="lg"
              className="h-10"
              disabled={busy}
              onClick={() => void respond("accept")}
            >
              {busy ? "Saving…" : "Accept invitation"}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-5 grid gap-4">
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}
          <Link
            to="/settings"
            className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-10 w-full")}
          >
            Go to personal settings
          </Link>
        </div>
      )}
    </>
  );
}
