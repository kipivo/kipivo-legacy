import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { Button } from "@kipivo/ui/components/button";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { parseOrgId } from "@/features/account/org-id";
import { useAccountSession } from "@/features/account/session";
import { AccountBoards } from "@/features/workbench/account-boards";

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
  if (session.status === "signed-out") {
    return <Navigate to="/sign-in" search={{ next: "/workbench", orgId }} replace />;
  }
  if (session.status === "signed-in") {
    return (
      <AccountBoards
        key={session.account.id}
        accountId={session.account.id}
        orgId={orgId}
        onSelect={(id) => void navigate({ to: "/workbench", search: { orgId: id } })}
      />
    );
  }
  const unavailable = session.status === "unavailable";
  return (
    <>
      <WorkspacePageHeader title="Workbench" />
      <p role={unavailable ? "alert" : "status"} className="text-sm text-muted-foreground">
        {unavailable ? "Unable to load your account." : "Opening your board…"}
      </p>
      {unavailable && (
        <Button variant="outline" className="mt-3" onClick={() => void refresh()}>
          Try again
        </Button>
      )}
    </>
  );
}
