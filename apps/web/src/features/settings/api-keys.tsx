import type { ApiClient } from "@kipivo/contract";
import { Button } from "@kipivo/ui/components/button";
import { Input } from "@kipivo/ui/components/input";
import { Label } from "@kipivo/ui/components/label";
import { copyText } from "@kipivo/ui/lib/clipboard";
import { useEffect, useId, useState, type SubmitEvent } from "react";
import { accountClient, errorStatus } from "@/features/account/client";
import { useAccountSession } from "@/features/account/session";

type Key = Awaited<ReturnType<ApiClient["accounts"]["me"]["apiKeys"]["list"]>>[number];

export function ApiKeySettings() {
  const nameId = useId();
  const { refresh } = useAccountSession();
  const [keys, setKeys] = useState<Key[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [secret, setSecret] = useState("");
  const [copy, setCopy] = useState<"copied" | "failed">();
  const [confirm, setConfirm] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const request = new AbortController();
    void accountClient()
      .then((client) => client.accounts.me.apiKeys.list(undefined, { signal: request.signal }))
      .then(
        (result) => {
          if (!request.signal.aborted) setKeys(result);
        },
        (cause: unknown) => {
          if (request.signal.aborted) return;
          setLoadFailed(true);
          if (errorStatus(cause) === 401) void refresh();
        },
      );
    return () => request.abort();
  }, [attempt, refresh]);

  async function create(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (!name) return;
    setError("");
    setBusy(true);
    try {
      const api = await accountClient();
      const { key, ...record } = await api.accounts.me.apiKeys.create({ name });
      setKeys((current) => [record, ...(current ?? [])]);
      setSecret(key);
      setCopy(undefined);
      form.reset();
    } catch (cause) {
      setError("Could not create the API key.");
      if (errorStatus(cause) === 401) void refresh();
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const api = await accountClient();
      await api.accounts.me.apiKeys.revoke({ id });
    } catch (cause) {
      const status = errorStatus(cause);
      if (status !== 404) {
        setError("Could not revoke the API key.");
        if (status === 401) void refresh();
        return;
      }
    } finally {
      setBusy(false);
    }
    setKeys((current) => current?.filter((key) => key.id !== id));
    setConfirm(undefined);
  }

  return (
    <section aria-label="API keys" className="grid gap-3">
      <div>
        <h3 className="font-medium">API keys</h3>
        <p className="text-sm text-muted-foreground">
          Give scripts access to read your account. Keys expire after 90 days.
        </p>
      </div>
      {loadFailed && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">
            Could not load API keys.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setLoadFailed(false);
              setAttempt((current) => current + 1);
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {!loadFailed && !keys && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading API keys…
        </p>
      )}
      {keys && (
        <>
          {secret ? (
            <div className="grid gap-2 rounded-lg border p-3">
              <p className="text-sm">Copy this key before closing. It is shown only once.</p>
              <code aria-label="New API key" className="select-all break-all text-sm">
                {secret}
              </code>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={async () => setCopy(await copyText(secret))}>
                  Copy API key
                </Button>
                <Button size="sm" variant="outline" onClick={() => setSecret("")}>
                  Done
                </Button>
              </div>
              {copy === "copied" && (
                <p role="status" className="text-sm">
                  Copied.
                </p>
              )}
              {copy === "failed" && (
                <p role="alert" className="text-sm text-destructive">
                  Could not copy the key.
                </p>
              )}
            </div>
          ) : (
            <form className="grid gap-2" onSubmit={(event) => void create(event)}>
              <Label htmlFor={nameId}>Key name</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id={nameId}
                  name="name"
                  className="min-w-32 flex-1"
                  maxLength={80}
                  required
                  autoComplete="off"
                  pattern={".*\\S.*"}
                  disabled={busy}
                />
                <Button size="sm" type="submit" disabled={busy || !!confirm}>
                  Create API key
                </Button>
              </div>
            </form>
          )}
          {!!keys.length && (
            <ul aria-label="Personal API keys" className="divide-y rounded-lg border">
              {keys.map((key) => (
                <li key={key.id} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <p className="text-sm font-medium wrap-anywhere">{key.name}</p>
                    <p className="text-xs text-muted-foreground">
                      ••••{key.suffix} · {key.active ? "Expires" : "Inactive"}{" "}
                      <time dateTime={key.expiresAt}>
                        {new Date(key.expiresAt).toLocaleDateString()}
                      </time>
                    </p>
                  </div>
                  {confirm === key.id ? (
                    <div className="flex flex-wrap items-start gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setConfirm(undefined)}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => void revoke(key.id)}
                      >
                        Confirm revoke
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={`Revoke ${key.name}`}
                      disabled={busy || !!confirm || !!secret}
                      onClick={() => setConfirm(key.id)}
                    >
                      Revoke
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
