import { m } from "@kipivo/i18n/messages";
import { useLocale } from "@/store/locale";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import { Field, FieldGroup, FieldLabel } from "@kipivo/ui/components/field";
import { Input } from "@kipivo/ui/components/input";
import {
  startRegistration,
  WebAuthnError,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import { useCallback, useEffect, useId, useState, type SubmitEvent } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";

type PasskeyRecord = {
  id: string;
  name?: string | null;
  deviceType?: string;
  backedUp?: boolean;
  createdAt?: string | null;
};

function formatDate(locale: string, value?: string | null) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toLocaleDateString(locale);
}

function isPasskeyRecord(value: unknown): value is PasskeyRecord {
  return Boolean(
    value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string",
  );
}

export function PasskeySection() {
  const { locale } = useLocale();
  const nameId = useId();
  const { refresh } = useAccountSession();
  const [passkeys, setPasskeys] = useState<PasskeyRecord[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; message: () => string } | null>(
    null,
  );

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoadFailed(false);
      try {
        const response = await authRequest("/passkey/list-user-passkeys", { signal });
        const data: unknown = await response.json();
        if (signal?.aborted) return;
        setPasskeys(Array.isArray(data) ? data.filter(isPasskeyRecord) : []);
      } catch (cause) {
        if (signal?.aborted) return;
        setLoadFailed(true);
        if (authErrorStatus(cause) === 401) void refresh();
      }
    },
    [refresh],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function addPasskey(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (typeof window === "undefined" || !("PublicKeyCredential" in window)) {
      setStatus({ kind: "error", message: m.settingsPasskeyUnsupported });
      return;
    }
    setBusy(true);
    setStatus(null);
    const trimmedName = label.trim();
    try {
      const query = trimmedName ? `?name=${encodeURIComponent(trimmedName)}` : "";
      const optionsResponse = await authRequest(`/passkey/generate-register-options${query}`);
      const optionsJSON = (await optionsResponse.json()) as PublicKeyCredentialCreationOptionsJSON;
      const registration = await startRegistration({ optionsJSON });
      const { clientExtensionResults: _, ...responseBody } = registration;
      await authRequest("/passkey/verify-registration", {
        body: {
          response: responseBody,
          ...(trimmedName ? { name: trimmedName } : {}),
        },
      });
      setLabel("");
      setStatus({ kind: "ok", message: m.settingsPasskeyAdded });
      await load();
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      if (cause instanceof WebAuthnError) {
        setStatus({
          kind: "error",
          message:
            cause.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"
              ? m.settingsPasskeyExists
              : cause.code === "ERROR_CEREMONY_ABORTED"
                ? m.settingsPasskeyCancelled
                : m.settingsPasskeyDeviceFailed,
        });
      } else {
        setStatus({ kind: "error", message: m.settingsPasskeyAddFailed });
      }
    } finally {
      setBusy(false);
    }
  }

  async function removePasskey(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setStatus(null);
    try {
      await authRequest("/passkey/delete-passkey", { body: { id } });
      setPasskeys((current) => (current ? current.filter((item) => item.id !== id) : current));
      setStatus({ kind: "ok", message: m.settingsPasskeyRemoved });
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setStatus({ kind: "error", message: m.settingsPasskeyRemoveFailed });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h3 className="font-medium">{m.settingsPasskeys()}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{m.settingsPasskeysHint()}</p>
      </div>

      {loadFailed ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span role="alert" className="text-destructive">
            {m.settingsPasskeysLoadFailed()}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            {m.settingsRetry()}
          </Button>
        </div>
      ) : passkeys === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          {m.settingsPasskeysLoading()}
        </p>
      ) : passkeys.length > 0 ? (
        <ul aria-label={m.settingsPasskeyList()} className="flex flex-col gap-2">
          {passkeys.map((item) => {
            const added = formatDate(locale, item.createdAt);
            return (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 px-4 py-3 text-sm"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">
                      {item.name?.trim() || m.settingsPasskey()}
                    </span>
                    {item.backedUp && (
                      <Badge variant="secondary">{m.settingsPasskeySynced()}</Badge>
                    )}
                  </div>
                  {added && (
                    <span className="text-xs text-muted-foreground">
                      {m.settingsPasskeyAddedDate({ date: added })}
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={deletingId === item.id}
                  onClick={() => void removePasskey(item.id)}
                >
                  {deletingId === item.id ? m.settingsRemoving() : m.settingsRemove()}
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{m.settingsPasskeysEmpty()}</p>
      )}

      <form className="flex flex-col gap-3" onSubmit={(event) => void addPasskey(event)}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={nameId}>{m.settingsPasskeyName()}</FieldLabel>
            <Input
              id={nameId}
              value={label}
              placeholder="MacBook Pro Touch ID"
              maxLength={64}
              disabled={busy}
              onChange={(event) => {
                setLabel(event.target.value);
                setStatus(null);
              }}
            />
          </Field>
        </FieldGroup>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="outline" disabled={busy} aria-busy={busy}>
            {busy ? m.settingsPasskeyWaiting() : m.settingsPasskeyAdd()}
          </Button>
          {status && (
            <span
              role={status.kind === "error" ? "alert" : "status"}
              className={status.kind === "error" ? "text-sm text-destructive" : "text-sm"}
            >
              {status.message()}
            </span>
          )}
        </div>
      </form>
    </section>
  );
}
