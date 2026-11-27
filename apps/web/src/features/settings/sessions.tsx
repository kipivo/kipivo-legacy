import { m } from "@kipivo/i18n/messages";
import { useLocale } from "@/store/locale";
import { MonitorIcon } from "@kipivo/ui/icons";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import { useEffect, useRef, useState } from "react";
import { authErrorCode, authErrorStatus, authRequest } from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";
import { readLoginSessions, type LoginSession } from "./account-auth";

const browsers: [RegExp, string][] = [
  [/Edg(?:A|iOS)?\//, "Edge"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const platforms: [RegExp, string][] = [
  [/iPhone|iPad/, "iOS"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Macintosh|Mac OS X/, "macOS"],
  [/Linux/, "Linux"],
];

function deviceLabel({ userAgent = "" }: LoginSession) {
  const agent = userAgent ?? "";
  const browser = browsers.find(([pattern]) => pattern.test(agent))?.[1];
  const platform = platforms.find(([pattern]) => pattern.test(agent))?.[1];
  return [browser, platform].filter(Boolean).join(" · ") || m.settingsDeviceUnknown();
}

type Revocation = { type: "other" } | { type: "single"; id: string };

export function SessionSettings({ sessionId }: { sessionId: string }) {
  const { locale } = useLocale();
  const displayDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const { refresh } = useAccountSession();
  const [sessions, setSessions] = useState<LoginSession[]>();
  const [attempt, retry] = useState(0);
  const [pending, setPending] = useState<Revocation>();
  const [busy, setBusy] = useState(false);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState<() => string>();
  const [feedback, setFeedback] = useState<() => string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const confirmation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const request = new AbortController();
    void readLoginSessions(sessionId, request.signal).then(
      (result) => {
        if (!request.signal.aborted) setSessions(result);
      },
      (failure) => {
        if (request.signal.aborted) return;
        setError(() => m.settingsDevicesLoadFailed);
        if (authErrorStatus(failure) === 401) void refresh();
      },
    );
    return () => request.abort();
  }, [sessionId, attempt, refresh]);

  function reload() {
    setSessions(undefined);
    setError(undefined);
    setFeedback(undefined);
    setPending(undefined);
    retry((previous) => previous + 1);
  }

  async function revoke() {
    if (!pending || !sessions || busy) return;
    setBusy(true);
    setError(undefined);
    setFeedback(undefined);
    try {
      await authRequest("/devices/revoke", { body: { ...pending, currentSessionId: sessionId } });
      if (pending.type === "single") {
        setSessions(sessions.filter(({ id }) => id !== pending.id));
        setFeedback(() => m.settingsDeviceSignedOut);
      } else {
        setSessions(sessions.filter(({ id }) => id === sessionId));
        setFeedback(() => m.settingsOtherDevicesSignedOut);
      }
    } catch (failure) {
      if (authErrorCode(failure) === "SESSION_NOT_FRESH") {
        setNeedsSignIn(true);
      } else {
        setError(() => m.settingsDeviceSignOutFailed);
        const status = authErrorStatus(failure);
        if (status === 401 || status === 409) await refresh();
      }
    } finally {
      // The confirmation controls disappear when the request settles.
      const active = document.activeElement;
      if (active === document.body || confirmation.current?.contains(active)) {
        heading.current?.focus({ preventScroll: true });
      }
      setPending(undefined);
      setBusy(false);
    }
  }

  async function signInAgain() {
    setBusy(true);
    setError(undefined);
    try {
      await authRequest("/sign-out", { body: {} });
      window.location.replace("/sign-in?next=/settings");
    } catch {
      setError(() => m.settingsCurrentDeviceSignOutFailed);
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 ref={heading} tabIndex={-1} className="font-medium">
            {m.settingsActiveSessions()}
          </h3>
          <p className="mt-1 text-muted-foreground">{m.settingsActiveSessionsHint()}</p>
        </div>
        {sessions && (
          <Button variant="outline" size="sm" disabled={!!pending} onClick={reload}>
            {m.settingsRefresh()}
          </Button>
        )}
      </div>
      {needsSignIn && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <p role="status">{m.settingsDevicesReauthRequired()}</p>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void signInAgain()}>
            {m.settingsSignOutAndBackIn()}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error()}
        </p>
      )}
      {!sessions ? (
        error ? (
          <Button variant="outline" className="self-start" onClick={reload}>
            {m.settingsRetry()}
          </Button>
        ) : (
          <p role="status" className="text-muted-foreground">
            {m.settingsDevicesLoading()}
          </p>
        )
      ) : (
        <ul aria-label={m.settingsDevicesList()} className="divide-y rounded-xl border">
          {sessions.map((session) => {
            const current = session.id === sessionId;
            return (
              <li
                key={session.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"
              >
                <MonitorIcon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1 basis-32">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <p className="font-medium">{deviceLabel(session)}</p>
                    {current && <Badge variant="secondary">{m.settingsCurrentDevice()}</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <time dateTime={session.expiresAt}>
                      {m.settingsExpires({ date: displayDate.format(new Date(session.expiresAt)) })}
                    </time>
                  </p>
                </div>
                {!current && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={m.settingsSignOutDeviceLabel({ device: deviceLabel(session) })}
                    disabled={!!pending || needsSignIn}
                    onClick={() => setPending({ type: "single", id: session.id })}
                  >
                    {m.settingsSignOut()}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pending ? (
        <div
          ref={confirmation}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
        >
          <p>
            {pending.type === "other"
              ? m.settingsSignOutOthersConfirm()
              : m.settingsSignOutDeviceConfirm()}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setPending(undefined);
                setError(undefined);
              }}
            >
              {m.actionCancel()}
            </Button>
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => void revoke()}>
              {busy ? m.settingsSigningOut() : m.settingsConfirmSignOut()}
            </Button>
          </div>
        </div>
      ) : !needsSignIn && sessions && sessions.length > 1 ? (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => setPending({ type: "other" })}
        >
          {m.settingsSignOutAllOthers()}
        </Button>
      ) : null}
      {feedback && <p role="status">{feedback()}</p>}
    </section>
  );
}
