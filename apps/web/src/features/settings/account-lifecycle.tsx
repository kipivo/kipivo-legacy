import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kipivo/ui/components/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@kipivo/ui/components/field";
import { Input } from "@kipivo/ui/components/input";
import { useId, useState, type SubmitEvent } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import type { CurrentAccount } from "@/features/account/client";
import { useAccountSession } from "@/features/account/session";

type ActionStatus = "idle" | "submitting" | "sent" | "unavailable" | "last-admin" | "failed";

export function EmailVerificationBanner({
  email,
  verified,
}: {
  email: string;
  verified?: boolean;
}) {
  const { refresh } = useAccountSession();
  const [status, setStatus] = useState<ActionStatus>("idle");

  if (verified === undefined) return null;

  async function resend() {
    if (status === "submitting") return;
    setStatus("submitting");
    try {
      await authRequest("/send-verification-email", {
        body: { email, callbackURL: "/settings" },
      });
      setStatus("sent");
    } catch (error) {
      const code = authErrorStatus(error);
      if (code === 401) await refresh();
      setStatus(code === 503 ? "unavailable" : "failed");
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/25 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Email verification</span>
        <Badge variant={verified ? "secondary" : "outline"}>
          {verified ? "Verified" : "Unverified"}
        </Badge>
      </div>
      {!verified && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={status === "submitting"}
            aria-busy={status === "submitting"}
            onClick={() => void resend()}
          >
            {status === "submitting" ? "Sending…" : "Resend verification email"}
          </Button>
          {status === "sent" && <span role="status">Verification email sent.</span>}
          {status === "unavailable" && (
            <span role="alert" className="text-destructive">
              Email delivery is not enabled on this instance.
            </span>
          )}
          {status === "failed" && (
            <span role="alert" className="text-destructive">
              Could not send verification email. Try again.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function ChangeEmailSection({
  account,
  verified,
}: {
  account: CurrentAccount;
  verified?: boolean;
}) {
  const emailId = useId();
  const { refresh } = useAccountSession();
  const [newEmail, setNewEmail] = useState("");
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [status, setStatus] = useState<ActionStatus>("idle");

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newEmail.trim();
    if (
      !trimmed ||
      trimmed.toLowerCase() === account.email.toLowerCase() ||
      status === "submitting"
    )
      return;
    setStatus("submitting");
    try {
      await authRequest("/change-email", {
        body: { newEmail: trimmed, callbackURL: "/settings" },
      });
      setPendingEmail(trimmed);
      setStatus("sent");
      setNewEmail("");
    } catch (error) {
      const code = authErrorStatus(error);
      if (code === 401) await refresh();
      setStatus(code === 503 ? "unavailable" : "failed");
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
      <div>
        <h3 className="font-medium">Email address</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {verified
            ? "Update the email used to sign in. First approve the request from your current email, then confirm the link sent to the new address."
            : "Update the email used to sign in. A verification link is sent to the new address before it changes."}
        </p>
      </div>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={emailId}>New email</FieldLabel>
          <Input
            id={emailId}
            type="email"
            autoComplete="email"
            value={newEmail}
            placeholder={account.email}
            required
            maxLength={254}
            disabled={status === "submitting"}
            onChange={(event) => {
              setNewEmail(event.target.value);
              setStatus("idle");
            }}
          />
          <FieldDescription>
            Current email: <span className="font-medium text-foreground">{account.email}</span>
          </FieldDescription>
        </Field>
      </FieldGroup>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="outline"
          disabled={
            status === "submitting" ||
            !newEmail.trim() ||
            newEmail.trim().toLowerCase() === account.email.toLowerCase()
          }
          aria-busy={status === "submitting"}
        >
          {status === "submitting" ? "Sending…" : "Change email"}
        </Button>
        {status === "sent" && (
          <span role="status">
            {verified
              ? `Approval link sent to ${account.email}. Approve it there first, then confirm the email sent to ${pendingEmail ?? "your new address"}.`
              : `Verification link sent to ${pendingEmail ?? "your new address"}. Open that link to finish changing your email.`}
          </span>
        )}
        {status === "unavailable" && (
          <span role="alert" className="text-destructive">
            Email delivery is not enabled on this instance.
          </span>
        )}
        {status === "failed" && (
          <span role="alert" className="text-destructive">
            Could not request an email change. Try another address.
          </span>
        )}
      </div>
    </form>
  );
}

export function DeleteAccountSection({ account }: { account: CurrentAccount }) {
  const confirmId = useId();
  const { refresh } = useAccountSession();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [status, setStatus] = useState<ActionStatus>("idle");
  const matches = confirmation.trim().toLowerCase() === account.email.toLowerCase();

  async function requestDeletion(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!matches || status === "submitting") return;
    setStatus("submitting");
    try {
      await authRequest("/delete-user", { body: { callbackURL: "/sign-in" } });
      setStatus("sent");
    } catch (error) {
      const code = authErrorStatus(error);
      if (code === 401) await refresh();
      setStatus(code === 409 ? "last-admin" : code === 503 ? "unavailable" : "failed");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-medium text-destructive">Delete account</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Permanently delete your account, personal board, files, and active sessions.
          </p>
        </div>
        <Button
          type="button"
          variant="destructive"
          onClick={() => {
            setConfirmation("");
            setStatus("idle");
            setOpen(true);
          }}
        >
          Delete account
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent closeLabel="Close delete account confirmation" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete {account.email}?</DialogTitle>
            <DialogDescription>
              This permanently removes your account, personal board, uploaded files, and active
              sessions. We will email a final confirmation link to complete deletion.
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={(event) => void requestDeletion(event)}>
            <Field>
              <FieldLabel htmlFor={confirmId}>Type {account.email} to confirm</FieldLabel>
              <Input
                id={confirmId}
                type="email"
                value={confirmation}
                autoComplete="off"
                disabled={status === "submitting" || status === "sent"}
                onChange={(event) => {
                  setConfirmation(event.target.value);
                  if (status !== "idle") setStatus("idle");
                }}
              />
            </Field>
            {status === "sent" && (
              <p role="status" className="text-sm text-foreground">
                Confirmation email sent. Open the link in your inbox to permanently delete this
                account.
              </p>
            )}
            {status === "last-admin" && (
              <p role="alert" className="text-sm text-destructive">
                Promote another administrator before deleting the last admin account.
              </p>
            )}
            {status === "unavailable" && (
              <p role="alert" className="text-sm text-destructive">
                Email delivery is not enabled on this instance.
              </p>
            )}
            {status === "failed" && (
              <p role="alert" className="text-sm text-destructive">
                Could not start account deletion. Try again.
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={!matches || status === "submitting" || status === "sent"}
                aria-busy={status === "submitting"}
              >
                {status === "submitting" ? "Sending…" : "Send confirmation link"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
