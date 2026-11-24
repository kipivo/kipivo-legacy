import type { AccountDetails } from "@kipivo/admin/directory";
import { canRevokeAccountSessions } from "@kipivo/rbac";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@kipivo/ui/components/dialog";
import { useEffect, useState } from "react";
import { providerLabel, roleLabel } from "@/features/account/access-labels";
import {
  accountClient,
  errorStatus,
  type CurrentAccount,
  type ListedAccount,
} from "@/features/account/client";
import { useEmailMethods } from "@/features/account/use-email-methods";

export function AccountDetailsDialog({
  account,
  viewer,
  onAccessError,
}: {
  account: ListedAccount;
  viewer: CurrentAccount;
  onAccessError(status: number | undefined): void;
}) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState<AccountDetails>();
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [writeError, setWriteError] = useState("");
  const [action, setAction] = useState<"revoke" | "send-link">();
  const [busy, setBusy] = useState(false);
  const id = account.id;
  const canRevoke = canRevokeAccountSessions(viewer, id);
  const canSendLink = viewer.permissions.includes("accounts.sign_in_links.send");
  const emailEnabled = useEmailMethods(open && canSendLink);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void accountClient()
      .then((api) => api.admin.accounts.details({ id }, { signal: controller.signal }))
      .then(
        (result) => {
          if (!controller.signal.aborted) setDetails(result);
        },
        (cause: unknown) => {
          if (controller.signal.aborted) return;
          const status = errorStatus(cause);
          onAccessError(status);
          setLoadError(
            status === 404 ? "This account could not be found." : "Unable to load this account.",
          );
        },
      );
    return () => controller.abort();
  }, [id, open, attempt, onAccessError]);

  async function runAction() {
    if (!action || busy) return;
    setBusy(true);
    setWriteError("");
    setNotice("");
    try {
      const api = await accountClient();
      if (action === "send-link") {
        await api.admin.accounts.signInLink.send({ id });
        setNotice("Sign-in link queued for delivery.");
      } else {
        const { revoked } = await api.admin.accounts.sessions.revoke({ id });
        setNotice(
          revoked
            ? `Signed out ${revoked} ${revoked === 1 ? "session" : "sessions"}.`
            : "This account has no active sessions.",
        );
        setDetails(undefined);
        setAttempt((current) => current + 1);
      }
      setAction(undefined);
    } catch (cause) {
      const status = errorStatus(cause);
      onAccessError(status);
      if (action === "revoke") {
        setWriteError("Unable to sign out this account’s devices. Try again.");
      } else if (status === 429) {
        setWriteError("A link was recently requested. Wait a minute before trying again.");
      } else if (status === 503) {
        setWriteError("Email delivery is unavailable.");
      } else {
        setWriteError("Unable to send a sign-in link.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        setDetails(undefined);
        setAction(undefined);
        setLoadError("");
        setNotice("");
        setWriteError("");
      }}
    >
      <DialogTrigger
        aria-label={`View account ${account.name}`}
        className="control-focus min-w-0 truncate rounded-sm text-left text-sm font-medium underline-offset-4 hover:underline"
      >
        {account.name}
      </DialogTrigger>
      <DialogContent showCloseButton={!busy} className="sm:max-w-md">
        <DialogHeader className="pe-8">
          <DialogTitle>Account details</DialogTitle>
          <DialogDescription className="wrap-anywhere">{account.email}</DialogDescription>
        </DialogHeader>
        {notice && <p role="status">{notice}</p>}
        {loadError ? (
          <div className="grid justify-items-start gap-3">
            <p role="alert" className="text-destructive">
              {loadError}
            </p>
            <Button
              variant="outline"
              onClick={() => {
                setLoadError("");
                setAttempt((current) => current + 1);
              }}
            >
              Retry
            </Button>
          </div>
        ) : details ? (
          <>
            <AccountFacts details={details} />
            {(canRevoke || canSendLink) && (
              <>
                {action === "revoke" && (
                  <p>All active sessions for this account will end. The user can sign in again.</p>
                )}
                {action === "send-link" && (
                  <div className="space-y-2 wrap-anywhere">
                    <p>
                      Send a one-time link to {details.email}. The link expires in five minutes.
                    </p>
                    {!details.emailVerified && (
                      <p className="text-muted-foreground">
                        Using the link will verify the email and clear the account’s existing
                        password, linked providers, and sessions.
                      </p>
                    )}
                  </div>
                )}
                {!action && canSendLink && emailEnabled === false && (
                  <p className="text-muted-foreground">Sign-in links require email delivery.</p>
                )}
                {writeError && (
                  <p role="alert" className="text-destructive">
                    {writeError}
                  </p>
                )}
                <DialogFooter>
                  {action ? (
                    <>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          setAction(undefined);
                          setWriteError("");
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant={action === "revoke" ? "destructive" : "default"}
                        disabled={busy}
                        aria-busy={busy}
                        onClick={() => void runAction()}
                      >
                        {action === "revoke"
                          ? busy
                            ? "Signing out…"
                            : "Confirm sign-out"
                          : busy
                            ? "Sending…"
                            : "Confirm send"}
                      </Button>
                    </>
                  ) : (
                    <>
                      {canSendLink && (
                        <Button
                          variant="outline"
                          disabled={emailEnabled !== true}
                          onClick={() => setAction("send-link")}
                        >
                          Send sign-in link
                        </Button>
                      )}
                      {canRevoke && (
                        <Button
                          variant="outline"
                          disabled={details.activeSessions === 0}
                          onClick={() => setAction("revoke")}
                        >
                          Sign out all devices
                        </Button>
                      )}
                    </>
                  )}
                </DialogFooter>
              </>
            )}
          </>
        ) : (
          <p role="status" className="text-muted-foreground">
            Loading account details…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AccountFacts({ details }: { details: AccountDetails }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border p-3">
      <div>
        <dt className="text-muted-foreground">Name</dt>
        <dd className="wrap-anywhere">{details.name}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Role</dt>
        <dd>{roleLabel[details.role]}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Email verification</dt>
        <dd>{details.emailVerified ? "Verified" : "Unverified"}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Created</dt>
        <dd>
          <time dateTime={details.createdAt}>
            {new Date(details.createdAt).toLocaleDateString()}
          </time>
        </dd>
      </div>
      <div>
        <dt className="text-muted-foreground">Active sessions</dt>
        <dd>{details.activeSessions}</dd>
      </div>
      <div className="col-span-2">
        <dt className="text-muted-foreground">Sign-in methods</dt>
        <dd className="mt-1 flex flex-wrap gap-1.5">
          {details.signInMethods.map((method) => (
            <Badge key={method} variant="secondary">
              {providerLabel[method] ?? method}
            </Badge>
          ))}
          {details.signInMethods.length === 0 && "None configured"}
        </dd>
      </div>
    </dl>
  );
}
