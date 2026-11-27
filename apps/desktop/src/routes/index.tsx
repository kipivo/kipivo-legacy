import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { createFileRoute } from "@tanstack/react-router";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { lazy, Suspense, useEffect, useState } from "react";
import { useDesktopSession } from "../features/account/use-session";
import { WelcomeScreen } from "../features/account/welcome";
import { useLocale } from "../features/preferences/locale";

const loadWorkbench = () => import("../features/workbench/workspace");
const SettingsWindow = lazy(() => import("../features/preferences/standalone"));

export const Route = createFileRoute("/")({ component: DesktopWindow });

function DesktopWindow() {
  if (isTauri() && getCurrentWindow().label === "settings") {
    return (
      <Suspense fallback={null}>
        <SettingsWindow />
      </Suspense>
    );
  }
  return <Workbench />;
}

function Workbench() {
  const { locale, setLocale } = useLocale();
  const { session, activity, errorMessage, signIn, signOut, updateAccount, cancelSignIn, retry } =
    useDesktopSession(locale);
  const [workspace, setWorkspace] = useState<Awaited<ReturnType<typeof loadWorkbench>>>();
  const [loadFailed, setLoadFailed] = useState(false);
  const signedIn = session.status === "ready" && Boolean(session.account);
  const preparing = session.status === "checking" || activity !== "idle";

  useEffect(() => {
    if (workspace || (!preparing && !signedIn)) return;
    let active = true;
    void loadWorkbench().then(
      (module) => {
        if (active) setWorkspace(module);
      },
      () => {
        // A failed preload can be retried once the session is ready.
        if (active && signedIn) setLoadFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [preparing, signedIn, workspace]);

  if (session.status !== "ready" || !session.account) {
    return (
      <WelcomeScreen
        locale={locale}
        onSelectLocale={setLocale}
        session={session}
        activity={activity}
        errorMessage={errorMessage}
        onSignIn={signIn}
        onCancel={cancelSignIn}
        onRetry={retry}
      />
    );
  }

  if (!workspace) {
    return (
      <main className="grid min-h-dvh place-content-center justify-items-center gap-3 px-6 text-center">
        {loadFailed ? (
          <>
            <p role="alert" className="text-sm">
              {m.desktopWorkbenchOpenFailed({}, { locale })}
            </p>
            <Button onClick={() => window.location.reload()}>
              {m.desktopAuthRetry({}, { locale })}
            </Button>
          </>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {m.workbenchOpening({}, { locale })}
          </p>
        )}
      </main>
    );
  }

  const SignedInWorkbench = workspace.default;
  return (
    <SignedInWorkbench
      account={session.account}
      activity={activity}
      error={errorMessage}
      onSignOut={signOut}
      onAccountChange={updateAccount}
    />
  );
}
