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
      aria-label="Authenticator setup QR code"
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
        <p className="font-medium">Save your backup codes</p>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => void copyCodes()}>
            {copied ? "Copied" : "Copy codes"}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onDismiss}>
            Done
          </Button>
        </div>
      </div>
      <p className="text-muted-foreground">
        Each code can be used once if you lose access to your authenticator app. Store them in a
        safe place; they will not be shown again.
      </p>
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
  const [setup, setSetup] = useState<SetupData | null>(null);
  const [savedBackupCodes, setSavedBackupCodes] = useState<string[] | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [manageDialog, setManageDialog] = useState<"disable" | "backup" | null>(null);
  const [managePassword, setManagePassword] = useState("");
  const [manageError, setManageError] = useState<string | null>(null);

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
        setError("Unexpected response from server. Try again.");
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
      setError(
        authErrorCode(cause) === "INVALID_PASSWORD"
          ? "The password is incorrect."
          : "Could not start two-factor setup. Try again.",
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
        setError("That verification code is invalid. Check your authenticator app and try again.");
      } else {
        setError("Could not verify the code. Try again.");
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
      setManageError(
        authErrorCode(cause) === "INVALID_PASSWORD"
          ? "The password is incorrect."
          : "Could not update two-factor settings. Try again.",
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
            <h3 className="font-medium">Two-factor authentication</h3>
            <Badge variant={enabled ? "secondary" : "outline"}>{enabled ? "Enabled" : "Off"}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Protect password sign-ins with a 6-digit authenticator code and one-time backup codes.
          </p>
        </div>
      </div>

      {savedBackupCodes && (
        <BackupCodesBox codes={savedBackupCodes} onDismiss={() => setSavedBackupCodes(null)} />
      )}

      {!enabled && !hasPassword && (
        <p className="text-sm text-muted-foreground">
          Set a password above before enabling two-factor authentication.
        </p>
      )}

      {!enabled && hasPassword && !setup && (
        <form className="flex flex-col gap-3" onSubmit={(event) => void startSetup(event)}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-enable-password`}>Current password</FieldLabel>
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
              <FieldDescription>
                Confirm your password to generate an authenticator QR code.
              </FieldDescription>
            </Field>
          </FieldGroup>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="outline" disabled={busy || !password}>
              {busy ? "Preparing…" : "Set up authenticator app"}
            </Button>
            {error && (
              <span role="alert" className="text-sm text-destructive">
                {error}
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
              <p className="font-medium">Scan this QR code in your authenticator app</p>
              <p className="text-muted-foreground">
                Use 1Password, Apple Passwords, Google Authenticator, or any TOTP app, then enter
                the 6-digit code below to finish enabling 2FA.
              </p>
              {manualSecret && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Manual key</span>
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
                      {copiedSecret ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <form className="flex flex-col gap-3" onSubmit={(event) => void verifySetup(event)}>
            <Field>
              <FieldLabel htmlFor={`${id}-verify-code`}>Verification code</FieldLabel>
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
                {busy ? "Verifying…" : "Verify and enable"}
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
                Cancel
              </Button>
              {error && (
                <span role="alert" className="text-sm text-destructive">
                  {error}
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
            Regenerate backup codes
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
            Disable two-factor
          </Button>
        </div>
      )}

      <Dialog
        open={manageDialog !== null}
        onOpenChange={(open) => {
          if (!open) setManageDialog(null);
        }}
      >
        <DialogContent closeLabel="Close two-factor dialog" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {manageDialog === "disable"
                ? "Disable two-factor authentication?"
                : "Regenerate backup codes"}
            </DialogTitle>
            <DialogDescription>
              {manageDialog === "disable"
                ? "Your account will no longer require an authenticator code during password sign-in."
                : "Generating new backup codes invalidates all previous unused backup codes."}
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={(event) => void submitManage(event)}>
            <Field>
              <FieldLabel htmlFor={`${id}-manage-password`}>Current password</FieldLabel>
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
                {manageError}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setManageDialog(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant={manageDialog === "disable" ? "destructive" : "default"}
                disabled={busy || !managePassword}
              >
                {busy
                  ? "Saving…"
                  : manageDialog === "disable"
                    ? "Disable two-factor"
                    : "Generate new codes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
