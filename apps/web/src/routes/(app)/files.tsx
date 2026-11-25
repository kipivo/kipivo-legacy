import { m } from "@kipivo/i18n/messages";
import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAccountSession } from "@/features/account/session";
import { FileSpace } from "@/components/files/space";
import { WorkspaceLoading } from "@/components/workspace-loading";
import { workspacePending } from "./-layout/pending";

export const Route = createFileRoute("/(app)/files")({
  ...workspacePending,
  head: () => ({ meta: [{ title: m.filesDocumentTitle() }] }),
  component: FilesRoute,
});

function FilesRoute() {
  const { session } = useAccountSession();
  if (session.status === "signed-out")
    return <Navigate to="/sign-in" search={{ next: "/files" }} replace />;

  return (
    <>
      <WorkspacePageHeader title={m.filesTitle()} description={m.filesDescription()} />
      {session.status === "signed-in" ? (
        <FileSpace key={session.account.id} />
      ) : session.status === "loading" ? (
        <WorkspaceLoading label={m.filesLoading()} />
      ) : (
        <p role="alert" className="text-sm text-muted-foreground">
          {m.filesUnavailable()}
        </p>
      )}
    </>
  );
}
