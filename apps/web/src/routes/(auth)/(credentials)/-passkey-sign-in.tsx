import { Button } from "@kipivo/ui/components/button";
import { FieldError } from "@kipivo/ui/components/field";
import {
  startAuthentication,
  WebAuthnError,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import { useState } from "react";
import { authRequest } from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";

export function PasskeySignIn() {
  const { session, refresh } = useAccountSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signIn() {
    if (busy) return;
    if (typeof window === "undefined" || !("PublicKeyCredential" in window)) {
      setError("Passkeys are not supported in this browser.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const optionsResponse = await authRequest("/passkey/generate-authenticate-options");
      const optionsJSON = (await optionsResponse.json()) as PublicKeyCredentialRequestOptionsJSON;
      const assertion = await startAuthentication({ optionsJSON });
      const { clientExtensionResults: _, ...responseBody } = assertion;
      await authRequest("/passkey/verify-authentication", {
        body: { response: responseBody },
      });
      const current = await refresh();
      if (current && current.status !== "signed-in") {
        setError("Could not confirm your session. Try again.");
      }
    } catch (cause) {
      if (cause instanceof WebAuthnError && cause.code === "ERROR_CEREMONY_ABORTED") {
        setError("Passkey sign-in was cancelled.");
      } else {
        setError("Could not sign in with a passkey. Try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 grid gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full"
        disabled={busy || session.status === "loading" || session.status === "signed-in"}
        aria-busy={busy}
        onClick={() => void signIn()}
      >
        {busy ? "Waiting for passkey…" : "Sign in with a passkey"}
      </Button>
      <FieldError>{error}</FieldError>
    </div>
  );
}
