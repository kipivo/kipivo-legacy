import { requireInstallation } from "@/features/account/install-status";
import { createFileRoute, Outlet } from "@tanstack/react-router";
import { WorkspaceFrame } from "@/layouts/workspace/frame";

export const Route = createFileRoute("/(app)")({
  staticData: { lang: "en" },
  beforeLoad: ({ cause }) => {
    if (cause !== "stay") return requireInstallation();
  },
  component: () => (
    <WorkspaceFrame>
      <Outlet />
    </WorkspaceFrame>
  ),
});
