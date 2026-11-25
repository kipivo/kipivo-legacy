import { createFileRoute } from "@tanstack/react-router";
import { requireInstallation } from "@/features/account/install-status";
import { BrandedLayout } from "@/routes/(auth)/-components/branded-layout";

export const Route = createFileRoute("/(auth)/(approval)")({
  staticData: { lang: "en" },
  beforeLoad: requireInstallation,
  component: () => <BrandedLayout />,
});
