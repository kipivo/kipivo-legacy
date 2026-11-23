import { useEffect, useRef, useState } from "react";
import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { FieldError } from "@kipivo/ui/components/field";
import { authRequest } from "./auth-client";

type Turnstile = {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      size: "compact" | "flexible";
      callback(token: string): void;
      "expired-callback"(): void;
      "error-callback"(): void;
      "unsupported-callback"(): void;
      "response-field": false;
    },
  ): string;
  remove(id: string): void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

export function RegistrationVerification({
  onToken,
  onRetry,
}: {
  onToken(token: string | null | undefined): void;
  onRetry(): void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    const mount = container.current;
    let script: HTMLScriptElement | undefined;
    let removeWidget: (() => void) | undefined;
    const fail = () => {
      if (abort.signal.aborted) return;
      onToken(undefined);
      setFailed(true);
    };
    async function render() {
      const response = await authRequest("/registration-methods", { signal: abort.signal });
      const { turnstile } = await response.json();
      if (abort.signal.aborted || !mount) return;
      if (turnstile === null) {
        onToken(null);
        return;
      }
      const { siteKey, action } = turnstile;
      if (typeof siteKey !== "string" || typeof action !== "string") return fail();
      if (!window.turnstile) {
        await new Promise<void>((resolve, reject) => {
          script = document.createElement("script");
          script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
          script.async = true;
          script.onload = () => resolve();
          script.onerror = reject;
          document.head.append(script);
        });
      }
      if (abort.signal.aborted) return;
      const api = window.turnstile;
      if (!api) return fail();
      const id = api.render(mount, {
        sitekey: siteKey,
        action,
        size: (mount.parentElement?.clientWidth ?? 300) < 300 ? "compact" : "flexible",
        callback(token) {
          if (abort.signal.aborted) return;
          setFailed(false);
          onToken(token);
        },
        "expired-callback"() {
          if (!abort.signal.aborted) onToken(undefined);
        },
        "error-callback": fail,
        "unsupported-callback": fail,
        "response-field": false,
      });
      removeWidget = () => api.remove(id);
    }

    void render().catch(fail);
    return () => {
      abort.abort();
      removeWidget?.();
      script?.remove();
    };
  }, [onToken]);

  return (
    <>
      <div ref={container} className="empty:hidden" />
      {failed && (
        <div className="flex flex-wrap items-center gap-2">
          <FieldError>{m.registrationVerificationUnavailable()}</FieldError>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {m.registrationVerificationRetry()}
          </Button>
        </div>
      )}
    </>
  );
}
