import { ChevronDownIcon, LoginIcon } from "@kipivo/ui/icons";
import { m } from "@kipivo/i18n/messages";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import { InitialsAvatar } from "@kipivo/ui/components/initials-avatar";
import { cn } from "@kipivo/ui/lib/utils";
import { Link, useLocation } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { roleLabel } from "./access-labels";
import { useAccountSession } from "./session";

const UserMenu = lazy(() => import("./menu"));

const appearances = {
  header: {
    buttonVariant: "outline",
    className: "h-9 max-w-36 gap-2 pr-2 pl-1",
    menuPosition: { side: "bottom", align: "end" },
  },
  sidebar: {
    buttonVariant: "ghost",
    className:
      "min-h-12 min-w-0 cursor-pointer justify-start gap-1.5 overflow-hidden rounded-control px-1.5 py-1 text-[13px] whitespace-nowrap hover:bg-workspace-selected aria-expanded:bg-workspace-selected sidebar-collapsed:justify-center sidebar-collapsed:px-0 [&>:not(:first-child)]:sidebar-label sidebar-collapsed:[&>:not(:first-child)]:absolute",
    menuPosition: { side: "top", align: "start" },
  },
  avatar: {
    buttonVariant: "ghost",
    className:
      "size-11 min-h-11 cursor-pointer rounded-full p-0 hover:bg-workspace-selected aria-expanded:bg-workspace-selected",
    menuPosition: { side: "bottom", align: "end" },
  },
} as const;

export function UserButton({
  className,
  variant = "header",
}: {
  className?: string;
  variant?: keyof typeof appearances;
}) {
  const { session } = useAccountSession();
  const onWorkbench = useLocation({ select: (location) => location.pathname === "/workbench" });
  const inHeader = variant === "header";
  const inSidebar = variant === "sidebar";
  const signInLabel = inHeader ? m.credentialSubmit() : "Sign in";
  const signInClassName = cn(
    buttonVariants({ variant: "outline" }),
    inSidebar &&
      "grid place-items-center sidebar-collapsed:px-0 [&>*]:col-start-1 [&>*]:row-start-1 [&>span]:sidebar-label",
    className,
  );
  const placeholder = (
    <span
      data-slot="account-placeholder"
      aria-hidden="true"
      className={
        inHeader
          ? cn(signInClassName, "pointer-events-none")
          : cn(
              inSidebar ? "h-12 w-full rounded-control" : "size-11 rounded-full",
              "bg-muted",
              className,
            )
      }
    >
      {inHeader && <span className="invisible">{signInLabel}</span>}
    </span>
  );

  if (session.status === "loading") return placeholder;
  if (session.status === "signed-in") {
    const { account } = session;
    const label = account[account.settings.menuLabel];
    const appearance = appearances[variant];
    return (
      <Suspense fallback={placeholder}>
        <UserMenu
          account={account}
          {...appearance.menuPosition}
          trigger={
            <Button
              variant={appearance.buttonVariant}
              className={cn(appearance.className, className)}
            >
              <InitialsAvatar name={account.name} />
              {inHeader && <span className="hidden truncate sm:inline">{label}</span>}
              {inSidebar && (
                <>
                  <span className="min-w-0 text-start">
                    <span className="block truncate font-medium">{label}</span>
                    <span className="block text-xs text-muted-foreground">
                      {roleLabel[account.role]}
                    </span>
                  </span>
                  <ChevronDownIcon
                    aria-hidden="true"
                    className="ms-auto size-3 rotate-180 text-muted-foreground"
                  />
                </>
              )}
            </Button>
          }
        />
      </Suspense>
    );
  }
  return (
    <Link
      to="/sign-in"
      search={onWorkbench ? { next: "/workbench" } : {}}
      aria-label={signInLabel}
      title={signInLabel}
      className={signInClassName}
    >
      {inSidebar && (
        <LoginIcon
          className="opacity-0 sidebar-collapsed:opacity-100 motion-safe:[transition:opacity_var(--sidebar-fade,0s)]"
          aria-hidden="true"
        />
      )}
      <span>{signInLabel}</span>
    </Link>
  );
}
