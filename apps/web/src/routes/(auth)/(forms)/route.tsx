import { createFileRoute, Outlet, useMatches } from "@tanstack/react-router";
import { AuthFormLayout } from "@/layouts/auth/form";

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    langSwitch?: boolean;
  }
}

export const Route = createFileRoute("/(auth)/(forms)")({ component: FormRoute });

function FormRoute() {
  const langSwitch = useMatches({ select: (matches) => matches.at(-1)?.staticData.langSwitch });
  return (
    <AuthFormLayout languageSwitch={langSwitch}>
      <Outlet />
    </AuthFormLayout>
  );
}
