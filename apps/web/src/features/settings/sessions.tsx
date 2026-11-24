import { MonitorIcon } from "@kipivo/ui/icons";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import { useEffect, useState } from "react";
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
const displayDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

function deviceLabel({ userAgent = "" }: LoginSession) {
  const agent = userAgent ?? "";
  const browser = browsers.find(([pattern]) => pattern.test(agent))?.[1];
  const platform = platforms.find(([pattern]) => pattern.test(agent))?.[1];
  return [browser, platform].filter(Boolean).join(" · ") || "Unknown device";
}

type Revocation = { type: "other" } | { type: "single"; id: string };

export function SessionSettings({
  accountId,
  sessionId,
}: {
  accountId: string;
  sessionId: string;
}) {
  const { refresh } = useAccountSession();
  const [sessions, setSessions] = useState<LoginSession[]>();
  const [attempt, retry] = useState(0);
  const [pending, setPending] = useState<Revocation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const request = new AbortController();
    void readLoginSessions(accountId, sessionId, request.signal).then(
      (result) => {
        if (!request.signal.aborted) setSessions(result);
      },
      (failure) => {
        if (request.signal.aborted) return;
        setError(
          authErrorCode(failure) === "SESSION_NOT_FRESH"
            ? "Sign out and sign in again to view your active devices."
            : "Could not load your devices.",
        );
        if (authErrorStatus(failure) === 401) void refresh();
      },
    );
    return () => request.abort();
  }, [accountId, sessionId, attempt, refresh]);

  function reload() {
    setSessions(undefined);
    setError("");
    setFeedback("");
    setPending(undefined);
    retry((previous) => previous + 1);
  }

  async function revoke() {
    if (!pending || !sessions || busy) return;
    const target =
      pending.type === "single" ? sessions.find(({ id }) => id === pending.id) : undefined;
    if (pending.type === "single" && (!target || target.id === sessionId)) return;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      if (target) {
        await authRequest("/revoke-session", { body: { token: target.token } });
        setSessions(sessions.filter(({ id }) => id !== target.id));
        setFeedback("Device signed out.");
      } else {
        await authRequest("/revoke-other-sessions", { body: {} });
        setSessions(sessions.filter(({ id }) => id === sessionId));
        setFeedback("Other devices signed out.");
      }
      setPending(undefined);
    } catch (failure) {
      setError("Could not sign out the device. Try again.");
      if (authErrorStatus(failure) === 401) await refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-medium">Active sessions</h3>
          <p className="mt-1 text-muted-foreground">
            Review devices currently signed in to this account.
          </p>
        </div>
        {sessions && (
          <Button variant="outline" size="sm" disabled={!!pending} onClick={reload}>
            Refresh
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!sessions ? (
        error ? (
          <Button variant="outline" className="self-start" onClick={reload}>
            Retry
          </Button>
        ) : (
          <p role="status" className="text-muted-foreground">
            Loading devices…
          </p>
        )
      ) : (
        <ul aria-label="Signed-in devices" className="divide-y rounded-xl border">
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
                    {current && <Badge variant="secondary">This device</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Expires{" "}
                    <time dateTime={session.expiresAt}>
                      {displayDate.format(new Date(session.expiresAt))}
                    </time>
                  </p>
                </div>
                {!current && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Sign out ${deviceLabel(session)}`}
                    disabled={!!pending}
                    onClick={() => setPending({ type: "single", id: session.id })}
                  >
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pending ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
          <p>
            {pending.type === "other" ? "Sign out all other devices?" : "Sign out this device?"}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                setPending(undefined);
                setError("");
              }}
            >
              Cancel
            </Button>
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => void revoke()}>
              {busy ? "Signing out…" : "Confirm sign out"}
            </Button>
          </div>
        </div>
      ) : sessions && sessions.length > 1 ? (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => setPending({ type: "other" })}
        >
          Sign out all other devices
        </Button>
      ) : null}
      {feedback && <p role="status">{feedback}</p>}
    </section>
  );
}
