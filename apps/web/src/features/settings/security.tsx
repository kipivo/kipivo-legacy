import { m } from "@kipivo/i18n/messages";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@kipivo/ui/components/field";
import { PasswordInput } from "@kipivo/ui/components/password-input";
import { Separator } from "@kipivo/ui/components/separator";
import { useEffect, useId, useState, type SubmitEvent } from "react";
import { providerLabel } from "@/features/account/access-labels";
import { authErrorCode, authErrorStatus, authRequest } from "@/features/account/auth-client";
import type { CurrentAccount } from "@/features/account/client";
import { useAccountSession } from "@/features/account/session";
import { useEmailMethods } from "@/features/account/use-email-methods";
import { readSignInMethods } from "./account-auth";
import { PasskeySection } from "./passkeys";
import { TwoFactorSection } from "./two-factor";

export function SecuritySettings({ account }: { account: CurrentAccount }) {
  const [attempt, retry] = useState(0);
  const [providers, setProviders] = useState<string[]>();
  const [failed, setFailed] = useState(false);
  const { session, refresh } = useAccountSession();
  const twoFactorEnabled = session.status === "signed-in" && session.twoFactorEnabled === true;

  useEffect(() => {
    const request = new AbortController();
    void readSignInMethods(account.id, request.signal).then(
      (result) => {
        if (!request.signal.aborted) setProviders(result);
      },
      (error) => {
        if (request.signal.aborted) return;
        setFailed(true);
        if (authErrorStatus(error) === 401) void refresh();
      },
    );
    return () => request.abort();
  }, [account.id, attempt, refresh]);

  if (failed) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-destructive">
          {m.settingsSignInMethodsFailed()}
        </p>
        <Button
          variant="outline"
          onClick={() => {
            setFailed(false);
            retry(attempt + 1);
          }}
        >
          {m.settingsRetry()}
        </Button>
      </div>
    );
  }
  if (!providers)
    return (
      <p role="status" className="text-muted-foreground">
        {m.settingsSignInMethodsLoading()}
      </p>
    );

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2">
        <h3 className="font-medium">{m.settingsSignInMethods()}</h3>
        {providers.length ? (
          <ul aria-label={m.settingsLinkedSignInMethods()} className="flex flex-wrap gap-2">
            {providers.map((provider) => (
              <li key={provider}>
                <Badge variant="secondary">
                  {provider === "credential"
                    ? m.credentialPassword()
                    : (providerLabel[provider] ?? provider)}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">{m.settingsSignInMethodsEmpty()}</p>
        )}
      </section>
      <Separator />
      {providers.includes("credential") ? (
        <ChangePassword />
      ) : (
        <PasswordSetup email={account.email} />
      )}
      <Separator />
      <TwoFactorSection hasPassword={providers.includes("credential")} enabled={twoFactorEnabled} />
      <Separator />
      <PasskeySection />
    </div>
  );
}

function ChangePassword() {
  const id = useId();
  const { refresh } = useAccountSession();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<"mismatch" | "invalid" | "failed" | "saved">();
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const newPassword = String(data.get("newPassword") ?? "");
    if (newPassword !== data.get("confirmPassword")) {
      setFeedback("mismatch");
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      await authRequest("/change-password", {
        body: {
          currentPassword: data.get("currentPassword"),
          newPassword,
          revokeOtherSessions: data.get("revoke") === "on",
        },
      });
      form.reset();
      setFeedback("saved");
      await refresh();
    } catch (error) {
      setFeedback(authErrorCode(error) === "INVALID_PASSWORD" ? "invalid" : "failed");
      if (authErrorStatus(error) === 401) await refresh();
    } finally {
      setBusy(false);
    }
  }
  const message =
    feedback === "mismatch"
      ? m.settingsPasswordMismatch()
      : feedback === "invalid"
        ? m.settingsPasswordIncorrect()
        : m.settingsPasswordChangeFailed();
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => void submit(event)}
      onChange={() => setFeedback(undefined)}
    >
      <h3 className="font-medium">{m.settingsChangePassword()}</h3>
      <FieldGroup>
        <Field data-invalid={feedback === "invalid" || undefined}>
          <FieldLabel htmlFor={`${id}-current`}>{m.settingsCurrentPassword()}</FieldLabel>
          <PasswordInput
            id={`${id}-current`}
            name="currentPassword"
            autoComplete="current-password"
            aria-invalid={feedback === "invalid" || undefined}
            disabled={busy}
            required
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${id}-new`}>{m.resetPasswordNewPassword()}</FieldLabel>
            <PasswordInput
              id={`${id}-new`}
              name="newPassword"
              autoComplete="new-password"
              aria-describedby={`${id}-requirements`}
              disabled={busy}
              required
              minLength={12}
              maxLength={128}
            />
            <FieldDescription id={`${id}-requirements`}>
              {m.credentialPasswordRequirement()}
            </FieldDescription>
          </Field>
          <Field data-invalid={feedback === "mismatch" || undefined}>
            <FieldLabel htmlFor={`${id}-confirm`}>{m.resetPasswordConfirmPassword()}</FieldLabel>
            <PasswordInput
              id={`${id}-confirm`}
              name="confirmPassword"
              autoComplete="new-password"
              aria-invalid={feedback === "mismatch" || undefined}
              disabled={busy}
              required
              maxLength={128}
            />
          </Field>
        </div>
        <Field orientation="horizontal">
          <input type="checkbox" name="revoke" id={`${id}-revoke`} disabled={busy} />
          <FieldLabel htmlFor={`${id}-revoke`}>{m.settingsPasswordSignOutOthers()}</FieldLabel>
        </Field>
      </FieldGroup>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? m.resetPasswordBusy() : m.resetPasswordSubmit()}
        </Button>
        {feedback === "saved" && <span role="status">{m.settingsPasswordUpdated()}</span>}
        {feedback && feedback !== "saved" && (
          <span role="alert" className="text-destructive">
            {message}
          </span>
        )}
      </div>
    </form>
  );
}

function PasswordSetup({ email }: { email: string }) {
  const enabled = useEmailMethods();
  const [state, setState] = useState<"sending" | "sent" | "failed">();
  async function send() {
    setState("sending");
    try {
      await authRequest("/request-password-reset", { body: { email } });
      setState("sent");
    } catch {
      setState("failed");
    }
  }
  return (
    <section className="flex flex-col items-start gap-3">
      <h3 className="font-medium">{m.settingsPasswordSetup()}</h3>
      <p className="text-muted-foreground">
        {enabled === false ? m.settingsPasswordSetupUnavailable() : m.settingsPasswordSetupHint()}
      </p>
      {enabled && (
        <Button
          variant="outline"
          disabled={state === "sending" || state === "sent"}
          onClick={() => void send()}
        >
          {state === "sending" ? m.settingsSending() : m.settingsPasswordSetupSendLink()}
        </Button>
      )}
      {state === "sent" && <p role="status">{m.settingsPasswordSetupSent()}</p>}
      {state === "failed" && (
        <p role="alert" className="text-destructive">
          {m.settingsPasswordSetupFailed()}
        </p>
      )}
    </section>
  );
}
