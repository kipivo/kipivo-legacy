import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { isCallError, isMyGo } from "mygo-runtime";
import { useEffect, useState } from "react";
import { Auth, events, type Account } from "../../mygo";

export type DesktopAccount = Account;
export type DesktopSession =
  | { status: "checking" }
  | { status: "unavailable" }
  | { status: "ready"; account: DesktopAccount | null };
type SignInProgress = "waiting" | "finishing";
export type DesktopAuthActivity = "idle" | "opening" | SignInProgress | "signing-out";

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
  if (isCallError(error) && Object.hasOwn(errorMessages, error.message)) {
    return error.message as AccountError;
  }
  return "actionFailed";
}

export function useDesktopSession(locale: Locale) {
  const native = isMyGo();
  const [session, setSession] = useState<DesktopSession>(() =>
    native ? { status: "checking" } : { status: "ready", account: null },
  );
  const [activity, setActivity] = useState<DesktopAuthActivity>("idle");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<AccountError>();

  useEffect(() => {
    if (!native) return;
    let active = true;
    void Auth.session().then(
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
  }, [attempt, native]);

  async function signIn() {
    if (!native) {
      setError("connectionUnavailable");
      return;
    }
    setActivity("opening");
    setError(undefined);
    const stopProgress = events.authProgress.on((progress) => {
      if (progress === "waiting" || progress === "finishing") setActivity(progress);
    });
    try {
      const account = await Auth.signIn();
      setSession({ status: "ready", account });
    } catch (cause) {
      setError(errorCode(cause));
    } finally {
      stopProgress();
      setActivity("idle");
    }
  }

  async function signOut() {
    if (!native) return;
    setActivity("signing-out");
    setError(undefined);
    try {
      await Auth.signOut();
      setSession({ status: "ready", account: null });
    } catch (cause) {
      setError(errorCode(cause));
    } finally {
      setActivity("idle");
    }
  }

  function cancelSignIn() {
    if (!native) return;
    void Auth.cancelSignIn().catch((cause) => setError(errorCode(cause)));
  }

  function retry() {
    setError(undefined);
    if (!native) return;
    setSession({ status: "checking" });
    setAttempt((current) => current + 1);
  }

  return {
    session,
    activity,
    errorMessage: error ? errorMessages[error]({}, { locale }) : null,
    signIn,
    signOut,
    cancelSignIn,
    retry,
  };
}
