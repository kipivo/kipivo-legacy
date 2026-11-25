import { renderMarkup } from "@kipivo/i18n";
import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { Input } from "@kipivo/ui/components/input";
import { Field, FieldError, FieldLabel } from "@kipivo/ui/components/field";
import { Navigate, useRouter } from "@tanstack/react-router";
import { useState, type SubmitEvent } from "react";
import { afterSignIn, type AuthSearch } from "@/routes/(auth)/-navigation";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";
import { useEmailMethods } from "@/features/account/use-email-methods";

type Method = "link" | "code" | "reset";
const errorMessages = {
  rateLimited: m.credentialRateLimited,
  session: m.credentialSession,
  sendFailed: m.emailSendFailed,
  invalidLink: m.emailSignInLinkInvalid,
  invalidCode: () => "Could not sign in. Check the code or request a new one.",
};

export function EmailForm({
  method,
  linkFailed,
  ...search
}: { method: Method; linkFailed?: boolean } & AuthSearch) {
  const router = useRouter();
  const enabled = useEmailMethods();
  const { session, refresh } = useAccountSession();
  const [sent, setSent] = useState<{ email: string; method: Method }>();
  const [pending, setPending] = useState<Method>();
  const [error, setError] = useState<keyof typeof errorMessages | undefined>(
    linkFailed ? "invalidLink" : undefined,
  );
  const recovery = method === "reset";
  // Magic-link and email-code screens still ship in English.
  const locale = recovery ? undefined : "en";
  const labels = {
    link: m.emailSignInLinkSubmit({}, { locale }),
    code: "Send sign-in code",
    reset: m.forgotPasswordSubmit(),
  };
  if (session.status === "signed-in" && !recovery)
    return <Navigate {...afterSignIn(search)} replace />;
  if (!enabled)
    return (
      <p role="status" className="mt-4 text-muted-foreground">
        {enabled === null
          ? m.emailMethodsChecking({}, { locale })
          : m.emailMethodsUnavailable({}, { locale })}
      </p>
    );
  const checkingCode = sent?.method === "code";
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget, event.nativeEvent.submitter);
    const selected = recovery && data.get("delivery") === "link" ? "link" : method;
    const address = String(data.get("email") ?? "").trim();
    setError(undefined);
    setPending(selected);
    try {
      if (checkingCode) {
        await authRequest("/sign-in/email-otp", {
          body: { email: sent.email, otp: String(data.get("code")) },
        });
        if ((await refresh())?.status !== "signed-in") setError("session");
      } else {
        if (selected === "link")
          await authRequest("/sign-in/magic-link", {
            body: {
              email: address,
              callbackURL: router.buildLocation(afterSignIn(search)).href,
              errorCallbackURL: router.buildLocation({
                to: recovery ? "/forgot-password" : "/magic-link",
                search,
              }).href,
            },
          });
        else if (selected === "reset")
          await authRequest("/request-password-reset", { body: { email: address } });
        else
          await authRequest("/email-otp/send-verification-otp", {
            body: { email: address, type: "sign-in" },
          });
        setSent({ email: address, method: selected });
      }
    } catch (cause) {
      setError(
        authErrorStatus(cause) === 429
          ? "rateLimited"
          : checkingCode
            ? "invalidCode"
            : "sendFailed",
      );
    } finally {
      setPending(undefined);
    }
  }
  return (
    <div className="mt-6 grid gap-4">
      {sent && (
        <p role="status" className="text-sm">
          {checkingCode ? (
            <>
              If an account exists for <strong className="break-all">{sent.email}</strong>, check
              your inbox for a six-digit code.
            </>
          ) : (
            renderMarkup(
              sent.method === "link"
                ? m.emailSignInLinkSent({}, { locale })
                : m.emailLinkSent({}, { locale }),
              { email: () => <strong className="break-all">{sent.email}</strong> },
            )
          )}
        </p>
      )}
      {(!sent || checkingCode) && (
        <form method="post" onSubmit={submit} className="grid gap-4" aria-busy={Boolean(pending)}>
          {checkingCode ? (
            <Field>
              <FieldLabel htmlFor="email-code">Sign-in code</FieldLabel>
              <Input
                key="code"
                id="email-code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </Field>
          ) : (
            <Field>
              <FieldLabel htmlFor="delivery-email">{m.credentialEmail({}, { locale })}</FieldLabel>
              <Input
                key="email"
                id="delivery-email"
                name="email"
                type="email"
                autoComplete="email"
                required
              />
            </Field>
          )}
          <FieldError>{error ? errorMessages[error]({}, { locale }) : null}</FieldError>
          <div className="grid gap-2">
            <Button disabled={Boolean(pending)} type="submit">
              {pending === method
                ? m.emailBusy({}, { locale })
                : checkingCode
                  ? "Verify and sign in"
                  : labels[method]}
            </Button>
            {recovery && (
              <Button
                disabled={Boolean(pending)}
                type="submit"
                name="delivery"
                value="link"
                variant="outline"
              >
                {pending === "link" ? m.emailBusy({}, { locale }) : labels.link}
              </Button>
            )}
          </div>
        </form>
      )}
      {sent && (
        <Button
          variant="outline"
          disabled={Boolean(pending)}
          onClick={() => {
            setSent(undefined);
            setError(undefined);
          }}
        >
          {method === "code" ? "Request another code" : m.emailRequestAnotherLink({}, { locale })}
        </Button>
      )}
    </div>
  );
}
