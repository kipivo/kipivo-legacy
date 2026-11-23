import { m } from "@kipivo/i18n/messages";
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { useDesktopSession } from "../features/account/use-session";
import { WelcomeScreen } from "../features/account/welcome";
import { useLocale, useSetLocale } from "../features/preferences/locale";

const SignedInWorkbench = lazy(() => import("../features/workbench/workspace"));

export const Route = createFileRoute("/")({ component: Workbench });

function Workbench() {
  const locale = useLocale();
  const setLocale = useSetLocale();
  const { session, activity, errorMessage, signIn, signOut, cancelSignIn, retry } =
    useDesktopSession(locale);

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

  return (
    <Suspense
      fallback={
        <main className="grid min-h-dvh place-items-center">
          <p role="status" className="text-sm text-muted-foreground">
            {m.workbenchOpening({}, { locale })}
          </p>
        </main>
      }
    >
      <SignedInWorkbench
        account={session.account}
        activity={activity}
        error={errorMessage}
        onSignOut={signOut}
      />
    </Suspense>
  );
}
