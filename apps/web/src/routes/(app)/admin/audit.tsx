import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { createFileRoute } from "@tanstack/react-router";
import { AdminAccessGate } from "./-access-gate";
import { AuditLog } from "./-audit-log";
import { workspacePending } from "@/routes/(app)/-layout/loading";

export const Route = createFileRoute("/(app)/admin/audit")({
  ...workspacePending,
  head: () => ({ meta: [{ title: "Audit log | Kipivo" }] }),
  component: AuditRoute,
});

function AuditRoute() {
  return (
    <>
      <WorkspacePageHeader
        title="Audit log"
        description="Review changes to account roles and instance configuration."
      />
      <AdminAccessGate returnTo="/admin/audit" permission="audit.read">
        {(account, onAccessError) => <AuditLog key={account.id} onAccessError={onAccessError} />}
      </AdminAccessGate>
    </>
  );
}
