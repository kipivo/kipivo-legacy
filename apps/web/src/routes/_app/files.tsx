import { m } from "@kipivo/i18n/messages";
import { WorkspacePageHeader } from "@kipivo/ui/blocks/page";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAccountSession } from "@/features/account/session";
import { FileSpace } from "@/features/files/space";

export const Route = createFileRoute("/_app/files")({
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
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {session.status === "unavailable" ? m.filesUnavailable() : m.filesLoading()}
        </p>
      )}
    </>
  );
}
