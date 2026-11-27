import { m } from "@kipivo/i18n/messages";
import { useLocale } from "@/store/locale";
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
        <span className="font-medium">{m.settingsEmailVerification()}</span>
        <Badge variant={verified ? "secondary" : "outline"}>
          {verified ? m.settingsEmailVerified() : m.settingsEmailUnverified()}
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
            {status === "submitting" ? m.settingsSending() : m.settingsEmailResend()}
          </Button>
          {status === "sent" && <span role="status">{m.settingsEmailVerificationSent()}</span>}
          {status === "unavailable" && (
            <span role="alert" className="text-destructive">
              {m.settingsEmailDeliveryDisabled()}
            </span>
          )}
          {status === "failed" && (
            <span role="alert" className="text-destructive">
              {m.settingsEmailVerificationFailed()}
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
        <h3 className="font-medium">{m.settingsEmail()}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {verified ? m.settingsEmailChangeVerifiedHint() : m.settingsEmailChangeHint()}
        </p>
      </div>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={emailId}>{m.settingsNewEmail()}</FieldLabel>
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
          <FieldDescription>{m.settingsCurrentEmail({ email: account.email })}</FieldDescription>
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
          {status === "submitting" ? m.settingsSending() : m.settingsChangeEmail()}
        </Button>
        {status === "sent" && pendingEmail && (
          <span role="status">
            {verified
              ? m.settingsChangeEmailApprovalSent({
                  currentEmail: account.email,
                  newEmail: pendingEmail,
                })
              : m.settingsChangeEmailVerificationSent({ newEmail: pendingEmail })}
          </span>
        )}
        {status === "unavailable" && (
          <span role="alert" className="text-destructive">
            {m.settingsEmailDeliveryDisabled()}
          </span>
        )}
        {status === "failed" && (
          <span role="alert" className="text-destructive">
            {m.settingsChangeEmailFailed()}
          </span>
        )}
      </div>
    </form>
  );
}

export function DeleteAccountSection({ account }: { account: CurrentAccount }) {
  const { locale } = useLocale();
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
          <h3 className="font-medium text-destructive">{m.settingsDeleteAccount()}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{m.settingsDeleteAccountHint()}</p>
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
          {m.settingsDeleteAccount()}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          lang={locale}
          closeLabel={m.settingsDeleteAccountClose()}
          className="sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>{m.settingsDeleteAccountConfirm({ email: account.email })}</DialogTitle>
            <DialogDescription>{m.settingsDeleteAccountWarning()}</DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={(event) => void requestDeletion(event)}>
            <Field>
              <FieldLabel htmlFor={confirmId}>
                {m.settingsDeleteAccountEnterEmail({ email: account.email })}
              </FieldLabel>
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
                {m.settingsDeleteAccountSent()}
              </p>
            )}
            {status === "last-admin" && (
              <p role="alert" className="text-sm text-destructive">
                {m.settingsDeleteAccountLastAdmin()}
              </p>
            )}
            {status === "unavailable" && (
              <p role="alert" className="text-sm text-destructive">
                {m.settingsEmailDeliveryDisabled()}
              </p>
            )}
            {status === "failed" && (
              <p role="alert" className="text-sm text-destructive">
                {m.settingsDeleteAccountFailed()}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                {m.actionCancel()}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={!matches || status === "submitting" || status === "sent"}
                aria-busy={status === "submitting"}
              >
                {status === "submitting" ? m.settingsSending() : m.settingsDeleteAccountSendLink()}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
