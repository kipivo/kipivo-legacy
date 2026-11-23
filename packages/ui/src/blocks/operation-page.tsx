import type { ReactNode } from "react";
import { Page, WorkspacePageHeader } from "./page";

export function OperationPage({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Page className="py-7 sm:py-10">
      <WorkspacePageHeader title={title} description={description} action={action} />
      <div className="min-w-0">{children}</div>
    </Page>
  );
}
