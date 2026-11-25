import { ActionCard } from "@kipivo/ui/blocks/action-card";
import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { buttonVariants } from "@kipivo/ui/components/button";
import { createFileRoute, Link } from "@tanstack/react-router";
import { AdminAccessGate } from "@/features/admin/access-gate";
import { workspacePending } from "@/layout/workspace-loading";

export const Route = createFileRoute("/(app)/admin/")({
  ...workspacePending,
  head: () => ({ meta: [{ title: "Administration | Kipivo" }] }),
  component: Admin,
});

function Admin() {
  return (
    <>
      <WorkspacePageHeader
        title="Administration"
        description="Manage access and configure this Kipivo instance."
      />
      <AdminAccessGate returnTo="/admin">
        {(account) => (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <ActionCard
              title="Accounts"
              description="Find accounts and review their access to Kipivo."
            >
              <Link to="/admin/accounts" className={buttonVariants({ variant: "outline" })}>
                Manage accounts
              </Link>
            </ActionCard>
            {account.permissions.includes("settings.manage") && (
              <ActionCard
                title="Configuration center"
                description="Configure email delivery and the account directory for this instance."
              >
                <Link to="/admin/config" className={buttonVariants({ variant: "outline" })}>
                  Open configuration
                </Link>
              </ActionCard>
            )}
            {account.permissions.includes("audit.read") && (
              <ActionCard
                title="Audit log"
                description="Review role changes and saved instance configuration."
              >
                <Link to="/admin/audit" className={buttonVariants({ variant: "outline" })}>
                  View audit log
                </Link>
              </ActionCard>
            )}
          </div>
        )}
      </AdminAccessGate>
    </>
  );
}
