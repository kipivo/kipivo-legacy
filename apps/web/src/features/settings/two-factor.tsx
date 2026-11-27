import { m } from "@kipivo/i18n/messages";
import { useLocale } from "@/store/locale";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kipivo/ui/components/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@kipivo/ui/components/field";
import { Input } from "@kipivo/ui/components/input";
import { PasswordInput } from "@kipivo/ui/components/password-input";
import { useId, useMemo, useState, type SubmitEvent } from "react";
import { encode } from "uqr";
import { authErrorCode, authErrorStatus, authRequest } from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";

type SetupData = {
  totpURI: string;
  backupCodes: string[];
};

function TotpQrCode({ uri }: { uri: string }) {
  const { size, path } = useMemo(() => {
    const encoded = encode(uri, { border: 2 });
    const segments: string[] = [];
    for (let y = 0; y < encoded.size; y++) {
      const row = encoded.data[y];
      if (!row) continue;
      for (let x = 0; x < encoded.size; x++) {
        if (row[x]) segments.push(`M${x},${y}h1v1h-1z`);
      }
    }
    return { size: encoded.size, path: segments.join("") };
  }, [uri]);

  return (
    <svg
      role="img"
      aria-label={m.settingsTwoFactorQr()}
      viewBox={`0 0 ${size} ${size}`}
      className="size-44 shrink-0 rounded-lg border bg-white p-2 text-black"
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}

function readTotpSecret(uri: string) {
  try {
    return new URL(uri).searchParams.get("secret");
  } catch {
    return null;
  }
}

function BackupCodesBox({ codes, onDismiss }: { codes: readonly string[]; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{m.settingsBackupCodesSave()}</p>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void copyCodes()}>
            {copied ? m.settingsCopied() : m.settingsBackupCodesCopy()}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            {m.settingsDone()}
          </Button>
        </div>
      </div>
      <p className="text-muted-foreground">{m.settingsBackupCodesHint()}</p>
      <ul className="grid grid-cols-2 gap-2 font-mono text-xs sm:grid-cols-2">
        {codes.map((code) => (
          <li key={code} className="rounded-md border bg-background px-2.5 py-1.5 text-center">
            {code}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TwoFactorSection({
  hasPassword,
  enabled,
}: {
  hasPassword: boolean;
  enabled: boolean;
}) {
  const id = useId();
  const { refresh } = useAccountSession();
  const { locale } = useLocale();
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [savedBackupCodes, setSavedBackupCodes] = useState<string[] | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<(() => string) | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [manageDialog, setManageDialog] = useState<"disable" | "backup" | null>(null);
  const [managePassword, setManagePassword] = useState("");
  const [manageError, setManageError] = useState<(() => string) | null>(null);

  const manualSecret = setup ? readTotpSecret(setup.totpURI) : null;

  async function startSetup(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      const response = await authRequest("/two-factor/enable", {
        body: { password, method: "totp" },
      });
      const data = (await response.json()) as Partial<SetupData>;
      if (typeof data.totpURI !== "string" || !Array.isArray(data.backupCodes)) {
        setError(() => m.settingsUnexpectedResponse);
        return;
      }
      setSetup({
        totpURI: data.totpURI,
        backupCodes: data.backupCodes.filter((item): item is string => typeof item === "string"),
      });
      setPassword("");
      setCode("");
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setError(() =>
        authErrorCode(cause) === "INVALID_PASSWORD"
          ? m.settingsTwoFactorPasswordIncorrect
          : m.settingsTwoFactorSetupFailed,
      );
    } finally {
      setBusy(false);
    }
  }

  async function verifySetup(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleaned = code.replace(/\s+/g, "");
    if (busy || !cleaned) return;
    setBusy(true);
    setError(null);
    try {
      await authRequest("/two-factor/verify-totp", { body: { code: cleaned } });
      if (setup?.backupCodes.length) setSavedBackupCodes(setup.backupCodes);
      setSetup(null);
      setCode("");
      await refresh();
    } catch (cause) {
      const errCode = authErrorCode(cause);
      if (errCode === "INVALID_CODE") {
        setError(() => m.settingsTwoFactorCodeInvalid);
      } else {
        setError(() => m.settingsTwoFactorVerifyFailed);
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitManage(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !manageDialog || !managePassword) return;
    setBusy(true);
    setManageError(null);
    try {
      if (manageDialog === "disable") {
        await authRequest("/two-factor/disable", { body: { password: managePassword } });
        setSavedBackupCodes(null);
        setManageDialog(null);
        setManagePassword("");
        await refresh();
      } else {
        const response = await authRequest("/two-factor/generate-backup-codes", {
          body: { password: managePassword },
        });
        const data = (await response.json()) as { backupCodes?: unknown };
        if (Array.isArray(data.backupCodes)) {
          setSavedBackupCodes(
            data.backupCodes.filter((item): item is string => typeof item === "string"),
          );
        }
        setManageDialog(null);
        setManagePassword("");
      }
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setManageError(() =>
        authErrorCode(cause) === "INVALID_PASSWORD"
          ? m.settingsTwoFactorPasswordIncorrect
          : m.settingsTwoFactorUpdateFailed,
      );
    } finally {
      setBusy(false);
    }
  }

  async function copySecret() {
    if (!manualSecret) return;
    try {
      await navigator.clipboard.writeText(manualSecret);
      setCopiedSecret(true);
    } catch {
      setCopiedSecret(false);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="font-medium">{m.settingsTwoFactor()}</h3>
            <Badge variant={enabled ? "secondary" : "outline"}>
              {enabled ? m.settingsTwoFactorEnabled() : m.settingsTwoFactorOff()}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{m.settingsTwoFactorHint()}</p>
        </div>
      </div>

      {savedBackupCodes && (
        <BackupCodesBox codes={savedBackupCodes} onDismiss={() => setSavedBackupCodes(null)} />
      )}

      {!enabled && !hasPassword && (
        <p className="text-sm text-muted-foreground">{m.settingsTwoFactorNeedsPassword()}</p>
      )}

      {!enabled && hasPassword && !setup && (
        <form className="flex flex-col gap-3" onSubmit={(event) => void startSetup(event)}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-enable-password`}>
                {m.settingsCurrentPassword()}
              </FieldLabel>
              <PasswordInput
                id={`${id}-enable-password`}
                value={password}
                autoComplete="current-password"
                disabled={busy}
                required
                onChange={(event) => {
                  setPassword(event.target.value);
                  setError(null);
                }}
              />
              <FieldDescription>{m.settingsTwoFactorPasswordHint()}</FieldDescription>
            </Field>
          </FieldGroup>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="outline" disabled={busy || !password}>
              {busy ? m.settingsTwoFactorPreparing() : m.settingsTwoFactorSetUpApp()}
            </Button>
            {error && (
              <span role="alert" className="text-sm text-destructive">
                {error()}
              </span>
            )}
          </div>
        </form>
      )}

      {!enabled && setup && (
        <div className="flex flex-col gap-4 rounded-xl border bg-muted/20 p-4">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <TotpQrCode uri={setup.totpURI} />
            <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
              <p className="font-medium">{m.settingsTwoFactorScan()}</p>
              <p className="text-muted-foreground">{m.settingsTwoFactorScanHint()}</p>
              {manualSecret && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">
                    {m.settingsTwoFactorManualKey()}
                  </span>
                  <div className="flex items-center gap-2">
                    <code className="truncate rounded-md border bg-background px-2.5 py-1.5 font-mono text-xs">
                      {manualSecret}
                    </code>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void copySecret()}
                    >
                      {copiedSecret ? m.settingsCopied() : m.settingsCopy()}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <form className="flex flex-col gap-3" onSubmit={(event) => void verifySetup(event)}>
            <Field>
              <FieldLabel htmlFor={`${id}-verify-code`}>{m.settingsVerificationCode()}</FieldLabel>
              <Input
                id={`${id}-verify-code`}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                maxLength={12}
                disabled={busy}
                required
                onChange={(event) => {
                  setCode(event.target.value);
                  setError(null);
                }}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy || !code.trim()}>
                {busy ? m.settingsTwoFactorVerifying() : m.settingsTwoFactorVerifyAndEnable()}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setSetup(null);
                  setError(null);
                }}
              >
                {m.actionCancel()}
              </Button>
              {error && (
                <span role="alert" className="text-sm text-destructive">
                  {error()}
                </span>
              )}
            </div>
          </form>
        </div>
      )}

      {enabled && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setManagePassword("");
              setManageError(null);
              setManageDialog("backup");
            }}
          >
            {m.settingsBackupCodesRegenerate()}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setManagePassword("");
              setManageError(null);
              setManageDialog("disable");
            }}
          >
            {m.settingsTwoFactorDisable()}
          </Button>
        </div>
      )}

      <Dialog
        open={manageDialog !== null}
        onOpenChange={(open) => {
          if (!open) setManageDialog(null);
        }}
      >
        <DialogContent
          lang={locale}
          closeLabel={m.settingsTwoFactorClose()}
          className="sm:max-w-md"
        >
          <DialogHeader>
            <DialogTitle>
              {manageDialog === "disable"
                ? m.settingsTwoFactorDisableConfirm()
                : m.settingsBackupCodesRegenerate()}
            </DialogTitle>
            <DialogDescription>
              {manageDialog === "disable"
                ? m.settingsTwoFactorDisableHint()
                : m.settingsBackupCodesRegenerateHint()}
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={(event) => void submitManage(event)}>
            <Field>
              <FieldLabel htmlFor={`${id}-manage-password`}>
                {m.settingsCurrentPassword()}
              </FieldLabel>
              <PasswordInput
                id={`${id}-manage-password`}
                value={managePassword}
                autoComplete="current-password"
                disabled={busy}
                required
                onChange={(event) => {
                  setManagePassword(event.target.value);
                  setManageError(null);
                }}
              />
            </Field>
            {manageError && (
              <p role="alert" className="text-sm text-destructive">
                {manageError()}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setManageDialog(null)}>
                {m.actionCancel()}
              </Button>
              <Button
                type="submit"
                variant={manageDialog === "disable" ? "destructive" : "default"}
                disabled={busy || !managePassword}
              >
                {busy
                  ? m.settingsSaving()
                  : manageDialog === "disable"
                    ? m.settingsTwoFactorDisable()
                    : m.settingsBackupCodesGenerate()}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
