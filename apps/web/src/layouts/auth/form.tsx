import type { ReactNode } from "react";
import { AuthPreferences } from "./preferences";

export function AuthFormLayout({
  children,
  languageSwitch,
}: {
  children: ReactNode;
  languageSwitch?: boolean;
}) {
  return (
    <main className="relative flex min-h-svh flex-col">
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-10 sm:top-[max(1.5rem,env(safe-area-inset-top))] sm:right-[max(1.5rem,env(safe-area-inset-right))]">
        <AuthPreferences languageSwitch={languageSwitch} />
      </div>
      <div className="page-gutter my-auto pt-[calc(5rem+env(safe-area-inset-top))] pb-20 [--page-max-width:76rem]">
        <div className="mx-auto max-w-[26rem]">{children}</div>
      </div>
    </main>
  );
}
