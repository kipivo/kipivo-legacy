import { ChevronUpIcon } from "@kipivo/ui/icons";
import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kipivo/ui/components/dropdown-menu";
import { InitialsAvatar } from "@kipivo/ui/components/initials-avatar";
import { SidebarMenuButton } from "@kipivo/ui/components/sidebar";
import type { DesktopAccount, DesktopAuthActivity } from "./use-session";

export function AccountControls({
  locale,
  account,
  activity,
  compact,
  onSignOut,
}: {
  locale: Locale;
  account: DesktopAccount;
  activity: DesktopAuthActivity;
  compact: boolean;
  onSignOut: () => Promise<void>;
}) {
  const options = { locale };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={m.desktopAuthAccount({}, options)}
        title={account.name}
        render={<SidebarMenuButton className="min-h-11 px-2 py-1.5 text-start" />}
      >
        <InitialsAvatar name={account.name} />
        {!compact && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{account.name}</span>
              <span className="block truncate text-xs font-normal text-muted-foreground">
                {account.email}
              </span>
            </span>
            <ChevronUpIcon aria-hidden="true" className="text-muted-foreground" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={compact ? "end" : "start"}
        side={compact ? "right" : "top"}
        className="w-60 max-w-(--available-width)"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="grid gap-0.5 px-2 py-1.5">
            <span className="truncate text-sm font-semibold text-foreground">{account.name}</span>
            <span className="truncate text-xs text-muted-foreground">{account.email}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            closeOnClick={false}
            disabled={activity === "signing-out"}
            onClick={() => void onSignOut()}
            className="cursor-pointer px-2"
          >
            {(activity === "signing-out" ? m.desktopAuthSigningOut : m.desktopAuthSignOut)(
              {},
              options,
            )}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
