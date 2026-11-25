import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { createFileRoute } from "@tanstack/react-router";
import { AdminAccessGate } from "@/features/admin/access-gate";
import { DirectorySettingsForm, EmailSettingsForm } from "@/features/settings/forms";
import { OAuthClientsSection } from "@/features/settings/oauth-clients";
import { workspacePending } from "@/layout/workspace-loading";

export const Route = createFileRoute("/(app)/admin/config")({
  ...workspacePending,
  head: () => ({ meta: [{ title: "Configuration center | Kipivo" }] }),
  component: ConfigurationRoute,
});

function ConfigurationRoute() {
  return (
    <>
      <WorkspacePageHeader
        title="Configuration center"
        description="Manage settings that apply to this Kipivo instance."
      />
      <AdminAccessGate returnTo="/admin/config" permission="settings.manage">
        {(account, onAccessError) => (
          <div key={account.id} className="divide-y divide-border">
            <DirectorySettingsForm onAccessError={onAccessError} />
            <EmailSettingsForm onAccessError={onAccessError} />
            <OAuthClientsSection />
          </div>
        )}
      </AdminAccessGate>
    </>
  );
}
