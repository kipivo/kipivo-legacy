import { createFileRoute } from "@tanstack/react-router";
import { loadAuthSearch, socialAuthSearch } from "@/routes/(auth)/-navigation";
import { BrandedLayout } from "@/routes/(auth)/-components/branded-layout";

export const Route = createFileRoute("/(auth)/(credentials)")({
  validateSearch: socialAuthSearch,
  beforeLoad: loadAuthSearch,
  component: () => <BrandedLayout languageSwitch />,
});
