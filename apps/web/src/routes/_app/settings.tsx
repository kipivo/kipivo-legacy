import { ActionCard } from "@kipivo/ui/blocks/action-card";
import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { buttonVariants } from "@kipivo/ui/components/button";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useAccountSession } from "@/features/account/session";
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
      <WorkspacePageHeader title="Settings" description="Manage preferences for your account." />
      {session.status === "signed-in" ? (
        <div key={session.account.id} className="flex flex-col gap-8">
          <section
            aria-label="Personal settings"
            className="overflow-hidden rounded-xl border bg-card"
          >
            <PersonalSettings account={session.account} sessionId={session.sessionId} />
          </section>
          {session.account.permissions.includes("settings.manage") && (
            <ActionCard
              title="Configuration center"
              description="Configure email delivery and the account directory for this instance."
            >
              <Link to="/admin/config" className={buttonVariants({ variant: "outline" })}>
                Open configuration
              </Link>
            </ActionCard>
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
