import { createFileRoute, Outlet } from "@tanstack/react-router";
import { loadAuthSearch, socialAuthSearch } from "@/routes/(auth)/-navigation";
import { BrandedLayout } from "@/layouts/auth/branded";

export const Route = createFileRoute("/(auth)/(credentials)")({
  validateSearch: socialAuthSearch,
  beforeLoad: loadAuthSearch,
  component: () => (
    <BrandedLayout languageSwitch>
      <Outlet />
    </BrandedLayout>
  ),
});
