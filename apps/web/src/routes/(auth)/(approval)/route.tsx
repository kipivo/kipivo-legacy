import { createFileRoute, Outlet } from "@tanstack/react-router";
import { requireInstallation } from "@/features/account/install-status";
import { BrandedLayout } from "@/layouts/auth/branded";

export const Route = createFileRoute("/(auth)/(approval)")({
  staticData: { lang: "en" },
  beforeLoad: requireInstallation,
  component: () => (
    <BrandedLayout>
      <Outlet />
    </BrandedLayout>
  ),
});
