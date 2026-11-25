import { WorkspaceLoading } from "@/components/workspace-loading";

// A pending child renders inside the persistent workspace frame.
export const workspacePending = {
  pendingComponent: WorkspaceLoading,
  pendingMs: 200,
  pendingMinMs: 150,
};
