import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

export type DesktopAccount = { name: string; email: string };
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
  return typeof error === "string" && Object.hasOwn(errorMessages, error)
    ? (error as AccountError)
    : "actionFailed";
}

export function useDesktopSession(locale: Locale) {
  const native = isTauri();
  const [session, setSession] = useState<DesktopSession>(() =>
    native ? { status: "checking" } : { status: "ready", account: null },
  );
  const [activity, setActivity] = useState<DesktopAuthActivity>("idle");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<AccountError>();

  useEffect(() => {
    if (!native) return;
    let active = true;
    void invoke<DesktopAccount | null>("auth_session").then(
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
    const progress = new Channel<SignInProgress>(setActivity);
    try {
      const account = await invoke<DesktopAccount | null>("auth_sign_in", { progress });
      setSession({ status: "ready", account });
    } catch (cause) {
      setError(errorCode(cause));
    } finally {
      setActivity("idle");
    }
  }

  async function signOut() {
    if (!native) return;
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

  function cancelSignIn() {
    if (!native) return;
    void invoke("auth_cancel_sign_in").catch((cause) => setError(errorCode(cause)));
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
