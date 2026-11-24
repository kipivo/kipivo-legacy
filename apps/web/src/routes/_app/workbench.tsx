import { m } from "@kipivo/i18n/messages";
import { createFileRoute } from "@tanstack/react-router";
import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { Button } from "@kipivo/ui/components/button";
import { useAccountSession } from "@/features/account/session";
import { PersonalBoard } from "@/features/workbench/personal-board";
import { Board } from "@kipivo/workbench";

export const Route = createFileRoute("/_app/workbench")({
  head: () => ({ meta: [{ title: "Workbench | Kipivo" }] }),
  component: Workbench,
});
function Workbench() {
  const { session, refresh } = useAccountSession();
  return (
    <>
      {session.status === "loading" || session.status === "unavailable" ? (
        <>
          <WorkspacePageHeader title="Workbench" />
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
      ) : session.status === "signed-in" ? (
        <PersonalBoard key={session.account.id} id={session.account.id} />
      ) : (
        <Board scope="guest" description={m.workbenchGuestStorage()} />
      )}
    </>
  );
}
