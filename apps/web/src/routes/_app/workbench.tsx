import { m } from "@kipivo/i18n/messages";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { Button } from "@kipivo/ui/components/button";
import { parseOrgId } from "@/features/account/org-id";
import { useAccountSession } from "@/features/account/session";
import { AccountBoards } from "@/features/workbench/account-boards";
import { localCheckDetails } from "@/features/workbench/local-check";
import { Board } from "@kipivo/workbench";

export const Route = createFileRoute("/_app/workbench")({
  head: () => ({ meta: [{ title: "Workbench | Kipivo" }] }),
  validateSearch: (search: Record<string, unknown>): { orgId?: string } => ({
    orgId: parseOrgId(search.orgId),
  }),
  component: Workbench,
});
function Workbench() {
  const { session, refresh } = useAccountSession();
  const { orgId } = Route.useSearch();
  const navigate = Route.useNavigate();
  if (orgId && session.status === "signed-out") {
    return <Navigate to="/sign-in" search={{ next: "/workbench", orgId }} replace />;
  }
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
        <AccountBoards
          key={session.account.id}
          accountId={session.account.id}
          orgId={orgId}
          onSelect={(id) => void navigate({ to: "/workbench", search: { orgId: id } })}
        />
      ) : (
        <Board
          scope="guest"
          description={m.workbenchGuestStorage()}
          renderTaskDetails={localCheckDetails(["guest"])}
        />
      )}
    </>
  );
}
