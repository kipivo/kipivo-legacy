import type { ReactNode } from "react";
import { UserButton } from "@/features/account/user-button";
import { ThemeSwitch } from "@/features/i18n/theme-switch";

export function HeaderActions({ children = <ThemeSwitch /> }: { children?: ReactNode }) {
  return (
    <div className="ms-auto flex min-h-9 items-center gap-2 sm:gap-3">
      {children}
      <UserButton className="h-auto self-stretch rounded-full" />
    </div>
  );
}
