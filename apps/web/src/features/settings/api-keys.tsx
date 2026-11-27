import { m } from "@kipivo/i18n/messages";
import { useLocale } from "@/store/locale";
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
  const { locale } = useLocale();
  const nameId = useId();
  const { refresh } = useAccountSession();
  const [keys, setKeys] = useState<Key[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [secret, setSecret] = useState("");
  const [copy, setCopy] = useState<"copied" | "failed">();
  const [confirm, setConfirm] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<() => string>();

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
    setError(undefined);
    setBusy(true);
    try {
      const api = await accountClient();
      const { key, ...record } = await api.accounts.me.apiKeys.create({ name });
      setKeys((current) => [record, ...(current ?? [])]);
      setSecret(key);
      setCopy(undefined);
      form.reset();
    } catch (cause) {
      setError(() => m.settingsApiKeyCreateFailed);
      if (errorStatus(cause) === 401) void refresh();
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const api = await accountClient();
      await api.accounts.me.apiKeys.revoke({ id });
    } catch (cause) {
      const status = errorStatus(cause);
      if (status !== 404) {
        setError(() => m.settingsApiKeyRevokeFailed);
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
    <section aria-label={m.settingsApiKeys()} className="grid gap-3">
      <div>
        <h3 className="font-medium">{m.settingsApiKeys()}</h3>
        <p className="text-sm text-muted-foreground">{m.settingsApiKeysHint()}</p>
      </div>
      {loadFailed && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">
            {m.settingsApiKeysLoadFailed()}
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setLoadFailed(false);
              setAttempt((current) => current + 1);
            }}
          >
            {m.settingsRetry()}
          </Button>
        </div>
      )}
      {!loadFailed && !keys && (
        <p role="status" className="text-sm text-muted-foreground">
          {m.settingsApiKeysLoading()}
        </p>
      )}
      {keys && (
        <>
          {secret ? (
            <div className="grid gap-2 rounded-lg border p-3">
              <p className="text-sm">{m.settingsApiKeyCopyHint()}</p>
              <code aria-label={m.settingsApiKeyNew()} className="select-all break-all text-sm">
                {secret}
              </code>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={async () => setCopy(await copyText(secret))}>
                  {m.settingsApiKeyCopy()}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setSecret("")}>
                  {m.settingsDone()}
                </Button>
              </div>
              {copy === "copied" && (
                <p role="status" className="text-sm">
                  {m.settingsApiKeyCopied()}
                </p>
              )}
              {copy === "failed" && (
                <p role="alert" className="text-sm text-destructive">
                  {m.settingsApiKeyCopyFailed()}
                </p>
              )}
            </div>
          ) : (
            <form className="grid gap-2" onSubmit={(event) => void create(event)}>
              <Label htmlFor={nameId}>{m.settingsApiKeyName()}</Label>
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
                  {m.settingsApiKeyCreate()}
                </Button>
              </div>
            </form>
          )}
          {!!keys.length && (
            <ul aria-label={m.settingsApiKeyList()} className="divide-y rounded-lg border">
              {keys.map((key) => (
                <li key={key.id} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <p className="text-sm font-medium wrap-anywhere">{key.name}</p>
                    <p className="text-xs text-muted-foreground">
                      ••••{key.suffix} ·{" "}
                      {key.active ? (
                        <time dateTime={key.expiresAt}>
                          {m.settingsExpires({
                            date: new Date(key.expiresAt).toLocaleDateString(locale),
                          })}
                        </time>
                      ) : (
                        <>
                          {m.settingsApiKeyInactive()}{" "}
                          <time dateTime={key.expiresAt}>
                            {new Date(key.expiresAt).toLocaleDateString(locale)}
                          </time>
                        </>
                      )}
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
                        {m.actionCancel()}
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => void revoke(key.id)}
                      >
                        {m.settingsApiKeyConfirmRevoke()}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={m.settingsApiKeyRevokeLabel({ name: key.name })}
                      disabled={busy || !!confirm || !!secret}
                      onClick={() => setConfirm(key.id)}
                    >
                      {m.settingsRevoke()}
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
          {error()}
        </p>
      )}
    </section>
  );
}
