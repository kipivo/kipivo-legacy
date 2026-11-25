import { installationRequired } from "@kipivo/auth/errors";
import { Button } from "@kipivo/ui/components/button";
import { PasswordInput } from "@kipivo/ui/components/password-input";
import { Input } from "@kipivo/ui/components/input";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldDescription,
  FieldGroup,
} from "@kipivo/ui/components/field";
import { useState, type ReactNode, type SubmitEvent } from "react";
import { m } from "@kipivo/i18n/messages";
import {
  authErrorCode,
  authErrorStatus,
  authRequest,
  emailAlreadyRegistered,
} from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";
import { SetupRequired } from "./setup-required";
import { RegistrationVerification } from "./turnstile";

function authErrorKey(error: unknown, creating: boolean) {
  const code = authErrorCode(error);
  if (creating && code === installationRequired) return "setup";
  if (creating && code === emailAlreadyRegistered) return "emailAlreadyRegistered";
  if (creating && (code === "MISSING_RESPONSE" || code === "VERIFICATION_FAILED"))
    return "verification";
  switch (authErrorStatus(error)) {
    case 401:
      return "invalid";
    case 403:
      return "blocked";
    case 429:
      return "rateLimited";
    case 400:
    case 409:
    case 422:
      return creating ? "cannotCreate" : "checkDetails";
    default:
      return "unavailable";
  }
}

/** Message functions read the locale on call, so the map can live at module scope. */
const errorMessages = {
  invalid: m.credentialInvalid,
  blocked: m.credentialBlocked,
  rateLimited: m.credentialRateLimited,
  cannotCreate: m.credentialCannotCreate,
  emailAlreadyRegistered: m.credentialEmailAlreadyRegistered,
  checkDetails: m.credentialCheckDetails,
  unavailable: m.credentialUnavailable,
  session: m.credentialSession,
  verification: m.registrationVerificationFailed,
} as const;

type CredentialError = keyof typeof errorMessages;
type CredentialOptions = { creating: boolean; passwordAction?: ReactNode };

function inputError({ validity }: HTMLInputElement) {
  if (validity.valid) return;
  return validity.valueMissing ? "required" : "invalid";
}

export function CredentialFields({
  creating,
  passwordAction,
  inlineErrors,
}: CredentialOptions & { inlineErrors?: boolean }) {
  const [nameInvalid, setNameInvalid] = useState(false);
  const [emailError, setEmailError] = useState<ReturnType<typeof inputError>>();
  const [passwordError, setPasswordError] = useState<ReturnType<typeof inputError>>();
  return (
    <FieldGroup>
      {creating && (
        <Field>
          <FieldLabel htmlFor="account-name">{m.credentialName()}</FieldLabel>
          <Input
            id="account-name"
            name="name"
            autoComplete="name"
            pattern="[\s\S]*\S[\s\S]*"
            aria-invalid={nameInvalid || undefined}
            aria-describedby={nameInvalid ? "account-name-error" : undefined}
            onInvalid={() => setNameInvalid(true)}
            onChange={(event) => {
              if (event.currentTarget.validity.valid) setNameInvalid(false);
            }}
            maxLength={128}
            required
            className="h-10"
          />
          {nameInvalid && (
            <p id="account-name-error" className="text-sm text-destructive">
              {m.credentialInvalidName()}
            </p>
          )}
        </Field>
      )}
      <Field>
        <FieldLabel htmlFor="account-email">{m.credentialEmail()}</FieldLabel>
        <Input
          id="account-email"
          name="email"
          placeholder="you@example.com"
          type="email"
          autoComplete="email"
          maxLength={254}
          required
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? "account-email-error" : undefined}
          onInvalid={(event) => {
            if (inlineErrors) setEmailError(inputError(event.currentTarget));
          }}
          onChange={(event) => {
            if (emailError) setEmailError(inputError(event.currentTarget));
          }}
          className="h-10"
        />
        {emailError && (
          <FieldError id="account-email-error">
            {emailError === "required" ? m.credentialEmailRequired() : m.credentialInvalidEmail()}
          </FieldError>
        )}
      </Field>
      <Field>
        <div className="flex items-baseline justify-between gap-2">
          <FieldLabel htmlFor="account-password">{m.credentialPassword()}</FieldLabel>
          {passwordAction}
        </div>
        <PasswordInput
          labels={{ show: m.credentialShowPassword(), hide: m.credentialHidePassword() }}
          id="account-password"
          name="password"
          autoComplete={creating ? "new-password" : "current-password"}
          minLength={creating ? 12 : undefined}
          required
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={creating ? "password-requirement" : undefined}
          onInvalid={(event) => {
            if (inlineErrors) setPasswordError(inputError(event.currentTarget));
          }}
          onChange={(event) => {
            if (passwordError) setPasswordError(inputError(event.currentTarget));
          }}
          className="h-10"
        />
        {creating &&
          (passwordError ? (
            <FieldError id="password-requirement">
              {passwordError === "required"
                ? m.credentialPasswordRequired()
                : m.credentialPasswordRequirement()}
            </FieldError>
          ) : (
            <FieldDescription id="password-requirement">
              {m.credentialPasswordRequirement()}
            </FieldDescription>
          ))}
      </Field>
    </FieldGroup>
  );
}

export function CredentialsForm({ creating, passwordAction }: CredentialOptions) {
  const { session, refresh } = useAccountSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CredentialError | "setup">();
  const [twoFactorPending, setTwoFactorPending] = useState(false);
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null);
  // An absent token means verification is pending. Null means it is disabled.
  const [captchaToken, setCaptchaToken] = useState<string | null>();
  const [verificationAttempt, setVerificationAttempt] = useState(0);
  const awaitingVerification = creating && captchaToken === undefined;

  function resetVerification() {
    setCaptchaToken(undefined);
    setVerificationAttempt((value) => value + 1);
  }

  async function submitTwoFactor(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = useBackupCode ? twoFactorCode.trim() : twoFactorCode.replace(/\s+/g, "");
    if (busy || !cleaned) return;
    setBusy(true);
    setTwoFactorError(null);
    try {
      await authRequest(
        useBackupCode ? "/two-factor/verify-backup-code" : "/two-factor/verify-totp",
        { body: { code: cleaned, trustDevice } },
      );
      const current = await refresh();
      if (current && current.status !== "signed-in") {
        setTwoFactorError(m.credentialSession());
      }
    } catch (cause) {
      const code = authErrorCode(cause);
      const status = authErrorStatus(cause);
      if (code === "INVALID_TWO_FACTOR_COOKIE") {
        setTwoFactorPending(false);
        setTwoFactorCode("");
        setError("invalid");
      } else if (code === "ACCOUNT_TEMPORARILY_LOCKED" || status === 429) {
        setTwoFactorError("Too many attempts. Wait a moment and try again.");
      } else if (code === "INVALID_CODE" || code === "INVALID_BACKUP_CODE" || status === 401) {
        setTwoFactorError(
          useBackupCode
            ? "That backup code is invalid or already used."
            : "That authenticator code is invalid. Try again.",
        );
      } else {
        setTwoFactorError("Could not verify your two-factor code. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || awaitingVerification) return;
    setError(undefined);
    const formElement = event.currentTarget;
    if (creating && !formElement.checkValidity()) {
      formElement.querySelector<HTMLInputElement>("input:invalid")?.focus();
      return;
    }
    const form = new FormData(formElement);
    const name = String(form.get("name") ?? "").trim();
    const credentials = {
      email: String(form.get("email")).trim(),
      password: String(form.get("password")),
    };
    setBusy(true);
    try {
      if (creating) {
        await authRequest("/sign-up/email", {
          body: { ...credentials, name },
          captchaToken: captchaToken ?? undefined,
        });
      } else {
        const response = await authRequest("/sign-in/email", { body: credentials });
        const payload: unknown = await response.json().catch(() => null);
        if (
          payload &&
          typeof payload === "object" &&
          "twoFactorRedirect" in payload &&
          payload.twoFactorRedirect === true
        ) {
          setTwoFactorPending(true);
          setUseBackupCode(false);
          setTwoFactorCode("");
          setTwoFactorError(null);
          return;
        }
      }
      const current = await refresh();
      if (current && current.status !== "signed-in") {
        setError("session");
      }
    } catch (cause) {
      const key = authErrorKey(cause, creating);
      if (
        key !== "emailAlreadyRegistered" ||
        String(new FormData(formElement).get("email") ?? "").trim() === credentials.email
      ) {
        setError(key);
      }
    } finally {
      if (creating && captchaToken) resetVerification();
      setBusy(false);
    }
  }

  if (!creating && twoFactorPending) {
    return (
      <form
        method="post"
        className="mt-7 grid gap-4 [&_input]:h-11 [&_input]:ps-3.5"
        onSubmit={(event) => void submitTwoFactor(event)}
        aria-busy={busy}
      >
        <FieldGroup>
          <Field>
            <div className="flex items-baseline justify-between gap-2">
              <FieldLabel htmlFor="two-factor-code">
                {useBackupCode ? "Backup code" : "Authenticator code"}
              </FieldLabel>
              <button
                type="button"
                className="control-focus rounded-sm text-sm font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
                onClick={() => {
                  setUseBackupCode((value) => !value);
                  setTwoFactorCode("");
                  setTwoFactorError(null);
                }}
              >
                {useBackupCode ? "Use authenticator app" : "Use a backup code"}
              </button>
            </div>
            <Input
              id="two-factor-code"
              name="code"
              inputMode={useBackupCode ? "text" : "numeric"}
              autoComplete={useBackupCode ? "off" : "one-time-code"}
              placeholder={useBackupCode ? "xxxxx-xxxxx" : "123456"}
              value={twoFactorCode}
              maxLength={32}
              required
              disabled={busy}
              onChange={(event) => {
                setTwoFactorCode(event.target.value);
                setTwoFactorError(null);
              }}
              className="h-10"
            />
            <FieldDescription>
              {useBackupCode
                ? "Enter one of your unused one-time backup codes."
                : "Enter the 6-digit code from your authenticator app."}
            </FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <input
              type="checkbox"
              id="trust-device"
              checked={trustDevice}
              disabled={busy}
              className="h-4! w-4!"
              onChange={(event) => setTrustDevice(event.target.checked)}
            />
            <FieldLabel htmlFor="trust-device">Trust this device for 30 days</FieldLabel>
          </Field>
        </FieldGroup>
        <FieldError>{twoFactorError}</FieldError>
        <Button
          type="submit"
          className="mt-1 h-11 w-full aria-disabled:opacity-50"
          focusableWhenDisabled={busy}
          disabled={busy || !twoFactorCode.trim()}
        >
          {busy ? "Verifying…" : "Verify and sign in"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-10 w-full"
          disabled={busy}
          onClick={() => {
            setTwoFactorPending(false);
            setTwoFactorCode("");
            setTwoFactorError(null);
          }}
        >
          Back to password sign-in
        </Button>
      </form>
    );
  }

  const label = busy
    ? creating
      ? m.credentialCreating()
      : m.credentialBusy()
    : creating
      ? m.credentialCreate()
      : m.credentialSubmit();

  return (
    <form
      method="post"
      noValidate={creating}
      key={String(creating)}
      className="mt-7 grid gap-4 [&_input]:h-11 [&_input]:ps-3.5"
      onSubmit={(event) => void submit(event)}
      onChange={({ target }) => {
        if (creating && target instanceof HTMLInputElement && target.name === "email") {
          setError((current) => (current === "emailAlreadyRegistered" ? undefined : current));
        }
      }}
      aria-busy={busy}
    >
      <CredentialFields
        creating={creating}
        passwordAction={passwordAction}
        inlineErrors={creating}
      />
      {creating && (
        <RegistrationVerification
          key={verificationAttempt}
          onToken={setCaptchaToken}
          onRetry={resetVerification}
        />
      )}
      <FieldError>
        {error === "setup" ? SetupRequired() : error ? errorMessages[error]() : null}
      </FieldError>
      <Button
        type="submit"
        className="mt-1 h-11 w-full aria-disabled:opacity-50"
        focusableWhenDisabled={busy}
        disabled={
          busy ||
          awaitingVerification ||
          session.status === "loading" ||
          session.status === "signed-in"
        }
      >
        {label}
      </Button>
    </form>
  );
}
