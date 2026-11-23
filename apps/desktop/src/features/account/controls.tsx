import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState, type ReactNode } from "react";

type Account = { name: string; email: string };
type Session =
  | { status: "checking" }
  | { status: "unavailable" }
  | { status: "ready"; account: Account | null };
type SignInProgress = "waiting" | "finishing";
type Activity = "idle" | "opening" | SignInProgress | "signing-out";

const errorMessages = {
  randomUnavailable: m.desktopAuthRandomUnavailable,
  busy: m.desktopAuthBusy,
  callbackUnavailable: m.desktopAuthCallbackUnavailable,
  browserUnavailable: m.desktopAuthBrowserUnavailable,
  timedOut: m.desktopAuthTimedOut,
  webOriginInvalid: m.desktopAuthWebOriginInvalid,
  connectionUnavailable: m.desktopAuthConnectionUnavailable,
  networkUnavailable: m.desktopAuthNetworkUnavailable,
  storageUnavailable: m.desktopAuthStorageUnavailable,
  linkExpired: m.desktopAuthLinkExpired,
  exchangeFailed: m.desktopAuthExchangeFailed,
  sessionMissing: m.desktopAuthSessionMissing,
  sessionUnverified: m.desktopAuthSessionUnverified,
  signOutFailed: m.desktopAuthSignOutFailed,
  sessionReadFailed: m.desktopAuthSessionReadFailed,
  sessionInvalid: m.desktopAuthSessionInvalid,
  actionFailed: m.desktopAuthActionFailed,
};

type AccountError = keyof typeof errorMessages;

function errorCode(error: unknown): AccountError {
  return typeof error === "string" && Object.hasOwn(errorMessages, error)
    ? (error as AccountError)
    : "actionFailed";
}

export function AccountControls({ locale }: { locale: Locale }) {
  return isTauri() ? <NativeAccountControls locale={locale} /> : null;
}

function NativeAccountControls({ locale }: { locale: Locale }) {
  const [session, setSession] = useState<Session>({ status: "checking" });
  const [activity, setActivity] = useState<Activity>("idle");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<AccountError>();
  const options = { locale };

  useEffect(() => {
    let active = true;
    void invoke<Account | null>("auth_session").then(
      (account) => {
        if (active) setSession({ status: "ready", account });
      },
      (cause) => {
        if (!active) return;
        setError(errorCode(cause));
        setSession({ status: "unavailable" });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  async function signIn() {
    setActivity("opening");
    setError(undefined);
    const progress = new Channel<SignInProgress>(setActivity);
    try {
      const account = await invoke<Account | null>("auth_sign_in", { progress });
      setSession({ status: "ready", account });
    } catch (cause) {
      setError(errorCode(cause));
    } finally {
      setActivity("idle");
    }
  }

  async function signOut() {
    setActivity("signing-out");
    setError(undefined);
    try {
      await invoke("auth_sign_out");
      setSession({ status: "ready", account: null });
    } catch (cause) {
      setError(errorCode(cause));
    } finally {
      setActivity("idle");
    }
  }

  let controls: ReactNode;
  if (session.status === "checking") {
    controls = <p role="status">{m.desktopAuthChecking({}, options)}</p>;
  } else if (session.status === "unavailable") {
    controls = (
      <Button
        variant="outline"
        onClick={() => {
          setError(undefined);
          setSession({ status: "checking" });
          setAttempt((current) => current + 1);
        }}
      >
        {m.desktopAuthRetry({}, options)}
      </Button>
    );
  } else if (session.account) {
    controls = (
      <>
        <p className="min-w-0 text-right wrap-anywhere">
          <span className="font-medium text-foreground">{session.account.name}</span>{" "}
          <span>{session.account.email}</span>
        </p>
        <Button variant="outline" onClick={signOut} disabled={activity === "signing-out"}>
          {(activity === "signing-out" ? m.desktopAuthSigningOut : m.desktopAuthSignOut)(
            {},
            options,
          )}
        </Button>
      </>
    );
  } else if (activity === "waiting") {
    controls = (
      <>
        <p role="status">{m.desktopAuthWaiting({}, options)}</p>
        <Button
          variant="outline"
          onClick={() => {
            void invoke("auth_cancel_sign_in").catch((cause) => setError(errorCode(cause)));
          }}
        >
          {m.actionCancel({}, options)}
        </Button>
      </>
    );
  } else if (activity === "opening" || activity === "finishing") {
    controls = (
      <p role="status">
        {(activity === "opening" ? m.desktopAuthOpening : m.desktopAuthFinishing)({}, options)}
      </p>
    );
  } else {
    controls = (
      <Button variant="outline" onClick={signIn}>
        {m.desktopAuthSignIn({}, options)}
      </Button>
    );
  }

  return (
    <section
      aria-label={m.desktopAuthAccount({}, options)}
      className="ml-auto grid min-w-0 gap-2 text-sm text-muted-foreground"
    >
      <div className="flex min-h-[38px] items-center justify-end gap-3">{controls}</div>
      {error && (
        <p role="alert" className="text-right text-destructive">
          {errorMessages[error]({}, options)}
        </p>
      )}
    </section>
  );
}
