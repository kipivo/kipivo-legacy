import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { Button } from "@kipivo/ui/components/button";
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
import type { DesktopAccount, DesktopAuthActivity } from "./use-session";

export function AccountControls({
  locale,
  account,
  activity,
  onSignOut,
}: {
  locale: Locale;
  account: DesktopAccount;
  activity: DesktopAuthActivity;
  onSignOut: () => Promise<void>;
}) {
  const options = { locale };

  return (
    <section
      aria-label={m.desktopAuthAccount({}, options)}
      className="flex min-h-9 min-w-0 items-center gap-2 text-sm text-muted-foreground"
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={m.desktopAuthAccount({}, options)}
          render={
            <Button variant="outline" className="h-9 max-w-44 gap-2 rounded-full pr-2.5 pl-0.5" />
          }
        >
          <InitialsAvatar name={account.name} />
          <span className="hidden truncate sm:inline">{account.name}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="bottom" className="w-60 max-w-(--available-width)">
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
    </section>
  );
}
