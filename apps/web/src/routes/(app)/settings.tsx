import { m } from "@kipivo/i18n/messages";
import { ActionCard } from "@kipivo/ui/blocks/action-card";
import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { buttonVariants } from "@kipivo/ui/components/button";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useAccountSession } from "@/features/account/session";
import { PersonalSettings } from "@/features/settings/personal-settings";
import { WorkspaceLoading } from "@/components/workspace-loading";
import { useLocale } from "@/store/locale";
import { workspacePending } from "./-pending";

export const Route = createFileRoute("/(app)/settings")({
  ...workspacePending,
  head: () => ({ meta: [{ title: m.settingsPageDocumentTitle() }] }),
  component: SettingsRoute,
});
function SettingsRoute() {
  const { locale } = useLocale();
  const { session } = useAccountSession();
  if (session.status === "signed-out")
    return <Navigate to="/sign-in" search={{ next: "/settings" }} replace />;
  return (
    <div lang={locale} className="contents">
      <WorkspacePageHeader title={m.settingsPageHeading()} description={m.settingsPageHint()} />
      {session.status === "signed-in" ? (
        <div key={session.account.id} className="flex flex-col gap-8">
          <section
            aria-label={m.desktopPersonalSettings()}
            className="overflow-hidden rounded-xl border bg-card"
          >
            <PersonalSettings account={session.account} sessionId={session.sessionId} />
          </section>
          {session.account.permissions.includes("settings.manage") && (
            <ActionCard title={m.settingsConfigCenter()} description={m.settingsConfigHint()}>
              <Link to="/admin/config" className={buttonVariants({ variant: "outline" })}>
                {m.settingsConfigOpen()}
              </Link>
            </ActionCard>
          )}
        </div>
      ) : session.status === "loading" ? (
        <WorkspaceLoading label={m.settingsPageLoading()} />
      ) : (
        <p role="alert" className="text-sm text-muted-foreground">
          {m.settingsPageUnavailable()}
        </p>
      )}
    </div>
  );
}
