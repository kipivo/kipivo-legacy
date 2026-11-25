import { createFileRoute, Outlet, useMatches } from "@tanstack/react-router";
import { AuthPreferences } from "@/routes/(auth)/-components/preferences";

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    langSwitch?: boolean;
  }
}

export const Route = createFileRoute("/(auth)/(forms)")({ component: FormLayout });

function FormLayout() {
  const langSwitch = useMatches({ select: (matches) => matches.at(-1)?.staticData.langSwitch });
  return (
    <main className="relative flex min-h-svh flex-col">
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-10 sm:top-[max(1.5rem,env(safe-area-inset-top))] sm:right-[max(1.5rem,env(safe-area-inset-right))]">
        <AuthPreferences languageSwitch={langSwitch} />
      </div>
      <div className="page-gutter my-auto pt-[calc(5rem+env(safe-area-inset-top))] pb-20 [--page-max-width:76rem]">
        <div className="mx-auto max-w-[26rem]">
          <Outlet />
        </div>
      </div>
    </main>
  );
}
