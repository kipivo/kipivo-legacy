import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@kipivo/ui/components/button";
import { useAccountSession } from "@/features/account/session";
import { pageHeader } from "@/layout/workspace-styles";
import { Board } from "@/features/workbench/board";

export const Route = createFileRoute("/_app/workbench")({
  head: () => ({ meta: [{ title: "Workbench | Kipivo" }] }),
  component: Workbench,
});
function Workbench() {
  const { session, refresh } = useAccountSession();
  const scope = session.status === "signed-in" ? `account:${session.account.id}` : "guest";
  return (
    <main>
      {session.status === "loading" || session.status === "unavailable" ? (
        <>
          <header className={pageHeader}>
            <h1 className="text-workspace-title">Workbench</h1>
          </header>
          <p
            role={session.status === "unavailable" ? "alert" : "status"}
            className="text-sm text-muted-foreground"
          >
            {session.status === "unavailable"
              ? "Unable to load your account."
              : "Opening your board…"}
          </p>
          {session.status === "unavailable" && (
            <Button variant="outline" className="mt-3" onClick={() => void refresh()}>
              Try again
            </Button>
          )}
        </>
      ) : (
        <Board
          key={scope}
          scope={scope}
          description={
            session.status === "signed-in"
              ? "Your account’s tasks are saved in this browser."
              : "Guest board · Tasks are saved in this browser."
          }
        />
      )}
    </main>
  );
}
