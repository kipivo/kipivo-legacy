import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import { parseOrgId } from "@/features/account/org-id";
import { useAccountSession } from "@/features/account/session";
import { AccountBoards } from "@/routes/(app)/-workbench/account-boards";
import { BoardHeader } from "@/routes/(app)/-workbench/board-header";
import { BoardLoading } from "@/routes/(app)/-workbench/board-loading";
import { workspacePending } from "./-layout/loading";

export const Route = createFileRoute("/(app)/workbench")({
  ...workspacePending,
  pendingComponent: WorkbenchLoading,
  head: () => ({ meta: [{ title: "Workbench | Kipivo" }] }),
  validateSearch: (search: Record<string, unknown>): { orgId?: string } => ({
    orgId: parseOrgId(search.orgId),
  }),
  component: Workbench,
});

function WorkbenchLoading() {
  return (
    <>
      <BoardHeader title={m.workbenchTitle({}, { locale: "en" })} />
      <BoardLoading />
    </>
  );
}

function Workbench() {
  const { session, refresh } = useAccountSession();
  const { orgId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [retrying, setRetrying] = useState(false);
  if (session.status === "signed-out") {
    return <Navigate to="/sign-in" search={{ next: "/workbench", orgId }} replace />;
  }
  if (session.status === "signed-in") {
    return (
      <AccountBoards
        key={`${session.account.id}:${session.sessionId}`}
        accountId={session.account.id}
        orgId={orgId}
        onSelect={(id) => void navigate({ to: "/workbench", search: { orgId: id } })}
      />
    );
  }
  if (session.status === "loading" || retrying) return <WorkbenchLoading />;

  return (
    <>
      <BoardHeader title={m.workbenchTitle({}, { locale: "en" })} />
      <p role="alert" className="text-sm text-muted-foreground">
        Unable to load your account.
      </p>
      <Button
        variant="outline"
        className="mt-3"
        onClick={() => {
          setRetrying(true);
          void refresh().finally(() => setRetrying(false));
        }}
      >
        Try again
      </Button>
    </>
  );
}
