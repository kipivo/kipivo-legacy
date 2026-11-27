import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { matchesShortcut } from "@kipivo/ui/lib/use-window-shortcut";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { useDesktopSession, type DesktopAccount } from "../account/use-session";
import { useAccountSettings } from "../account/use-settings";
import { bindings } from "./bindings";
import { useLocale } from "./locale";
import { PersonalSettingsScreen } from "./screen";

function closeWindow() {
  void getCurrentWindow().close();
}

export default function SettingsWindow() {
  const { locale } = useLocale();
  const { session, errorMessage, retry, updateAccount } = useDesktopSession(locale);

  useEffect(() => {
    const title = m.desktopPersonalSettings({}, { locale });
    document.title = title;
    void getCurrentWindow().setTitle(title);
  }, [locale]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      // Search and popup handlers get the first opportunity to consume Escape.
      if (
        matchesShortcut(event, bindings.clearSearch) ||
        matchesShortcut(event, bindings.closeSettings)
      ) {
        event.preventDefault();
        closeWindow();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  if (session.status === "ready" && session.account) {
    return <AccountSettings account={session.account} onAccountChange={updateAccount} />;
  }

  return (
    <main className="grid h-dvh place-content-center justify-items-center gap-3 px-6 text-center text-sm">
      <div
        aria-hidden="true"
        data-tauri-drag-region
        className="fixed inset-x-0 top-0 hidden h-11 in-data-[desktop-titlebar=overlay]:block"
      />
      {session.status === "checking" ? (
        <p role="status">{m.desktopAuthChecking({}, { locale })}</p>
      ) : (
        <>
          <p role="alert">{errorMessage ?? m.desktopAuthSessionExpired({}, { locale })}</p>
          {session.status === "unavailable" ? (
            <Button onClick={retry}>{m.desktopAuthRetry({}, { locale })}</Button>
          ) : (
            <Button onClick={closeWindow}>{m.actionClose({}, { locale })}</Button>
          )}
        </>
      )}
    </main>
  );
}

function AccountSettings({
  account,
  onAccountChange,
}: {
  account: DesktopAccount;
  onAccountChange: (account: DesktopAccount | null) => void;
}) {
  const { menuLabel, preferencesError, retryPreferences, saveMenuLabel, saveName } =
    useAccountSettings(onAccountChange);
  return (
    <PersonalSettingsScreen
      account={account}
      menuLabel={menuLabel}
      preferencesError={preferencesError}
      onRetryPreferences={retryPreferences}
      onSaveMenuLabel={saveMenuLabel}
      onSaveName={saveName}
    />
  );
}
