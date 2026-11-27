import { useEffect, useRef, useState } from "react";
import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { FieldError } from "@kipivo/ui/components/field";
import { useLocale } from "@/store/locale";
import { authRequest } from "@/features/account/auth-client";

const widgetLanguages = { en: "en", "zh-CN": "zh-cn" } as const;

type TurnstileConfig = { siteKey: string; action: string };

type Turnstile = {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      language: "en" | "zh-cn";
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
  const config = useRef<TurnstileConfig>(undefined);
  const [failed, setFailed] = useState(false);
  const { locale } = useLocale();
  const language = widgetLanguages[locale];

  useEffect(() => {
    onToken(undefined);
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
      if (!mount) return;
      let settings = config.current;
      if (!settings) {
        const response = await authRequest("/registration-methods", { signal: abort.signal });
        const { turnstile } = await response.json();
        if (abort.signal.aborted) return;
        if (turnstile === null) {
          setFailed(false);
          onToken(null);
          return;
        }
        const { siteKey, action } = turnstile;
        if (typeof siteKey !== "string" || typeof action !== "string") return fail();
        settings = { siteKey, action };
        config.current = settings;
      }
      setFailed(false);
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
        sitekey: settings.siteKey,
        action: settings.action,
        language,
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
  }, [language, onToken]);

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
