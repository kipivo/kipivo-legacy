import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAccountSession } from "@/features/account/session";
import { DirectorySettingsForm, EmailSettingsForm } from "@/features/settings/forms";
import { PersonalSettings } from "@/features/settings/personal-settings";
export const Route = createFileRoute("/_app/settings")({
  head: () => ({ meta: [{ title: "Settings | Kipivo" }] }),
  component: SettingsRoute,
});
function SettingsRoute() {
  const { session } = useAccountSession();
  if (session.status === "signed-out")
    return <Navigate to="/sign-in" search={{ next: "/settings" }} replace />;
  return (
    <>
      <WorkspacePageHeader
        title="Settings"
        description={
          session.status === "signed-in" && session.account.permissions.includes("settings.manage")
            ? "Manage your personal preferences and instance configuration."
            : "Manage preferences for your account."
        }
      />
      {session.status === "signed-in" ? (
        <div key={session.account.id} className="flex flex-col gap-8">
          <section
            aria-label="Personal settings"
            className="overflow-hidden rounded-xl border bg-card"
          >
            <PersonalSettings account={session.account} sessionId={session.sessionId} />
          </section>
          {session.account.permissions.includes("settings.manage") && (
            <section aria-labelledby="instance-settings" className="divide-y divide-border">
              <h2 id="instance-settings" className="pb-3 text-lg font-semibold tracking-tight">
                Instance settings
              </h2>
              <DirectorySettingsForm />
              <EmailSettingsForm />
            </section>
          )}
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {session.status === "unavailable"
            ? "Account settings are unavailable. Reload to try again."
            : "Loading settings…"}
        </p>
      )}
    </>
  );
}
