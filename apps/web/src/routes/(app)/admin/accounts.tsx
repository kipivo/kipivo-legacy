import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { createFileRoute } from "@tanstack/react-router";
import { AccountDirectory } from "@/routes/(app)/admin/-directory/list";
import { AdminAccessGate } from "./-access-gate";
import { workspacePending } from "@/routes/(app)/-layout/pending";

export const Route = createFileRoute("/(app)/admin/accounts")({
  ...workspacePending,
  head: () => ({ meta: [{ title: "Accounts | Kipivo" }] }),
  component: AccountsRoute,
});

function AccountsRoute() {
  return (
    <>
      <WorkspacePageHeader
        title="Accounts"
        description="Find accounts, review account details, and manage access."
      />
      <AdminAccessGate returnTo="/admin/accounts">
        {(account, onAccessError) => (
          <AccountDirectory key={account.id} viewer={account} onAccessError={onAccessError} />
        )}
      </AdminAccessGate>
    </>
  );
}
