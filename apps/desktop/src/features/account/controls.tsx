import { ChevronUpIcon, LogoutIcon, SettingsIcon } from "@kipivo/ui/icons";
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
import { SidebarMenuButton, SidebarMenuItem } from "@kipivo/ui/components/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@kipivo/ui/components/tooltip";
import { ariaShortcut, useWindowShortcut } from "@kipivo/ui/lib/use-window-shortcut";
import { invoke } from "@tauri-apps/api/core";
import { useState } from "react";
import { bindings } from "../preferences/bindings";
import type { DesktopAccount, DesktopAuthActivity } from "./use-session";
import { useAccountSettings } from "./use-settings";

export function AccountControls({
  locale,
  account,
  activity,
  error,
  compact,
  onSignOut,
  onAccountChange,
}: {
  locale: Locale;
  account: DesktopAccount;
  activity: DesktopAuthActivity;
  error: string | null;
  compact: boolean;
  onSignOut: () => Promise<void>;
  onAccountChange: (account: DesktopAccount | null) => void;
}) {
  const options = { locale };
  const settingsTitle = m.desktopPersonalSettings({}, options);
  const { menuLabel } = useAccountSettings(onAccountChange);
  const [openFailed, setOpenFailed] = useState(false);
  const signingOut = activity === "signing-out";
  const primaryLabel = account[menuLabel ?? "name"];
  const secondaryLabel = menuLabel === "email" ? account.name : account.email;

  async function openSettings() {
    setOpenFailed(false);
    try {
      await invoke("open_settings_window");
    } catch {
      setOpenFailed(true);
    }
  }

  useWindowShortcut(bindings.openSettings, openSettings, { enabled: !signingOut });

  return (
    <>
      <SidebarMenuItem>
        <Tooltip disabled={!compact}>
          <TooltipTrigger
            render={
              <SidebarMenuButton
                type="button"
                aria-label={settingsTitle}
                aria-keyshortcuts={ariaShortcut(bindings.openSettings)}
                disabled={signingOut}
                onClick={() => void openSettings()}
              />
            }
          >
            <SettingsIcon aria-hidden="true" />
            <span className="group-data-[compact=true]/sidebar:sr-only">{settingsTitle}</span>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            {settingsTitle}
          </TooltipContent>
        </Tooltip>
        {openFailed && (
          <p
            role="alert"
            className="fixed bottom-3 left-1/2 z-50 max-w-[90vw] -translate-x-1/2 rounded-lg border bg-popover px-4 py-2 text-sm text-destructive"
          >
            {m.desktopSettingsOpenFailed({}, options)}
          </p>
        )}
      </SidebarMenuItem>
      <SidebarMenuItem>
        <DropdownMenu>
          <Tooltip disabled={!compact}>
            <TooltipTrigger
              render={
                <DropdownMenuTrigger
                  aria-label={m.desktopAuthAccount({}, options)}
                  title={compact ? undefined : primaryLabel}
                  render={<SidebarMenuButton className="min-h-11 px-2 py-1.5 text-start" />}
                />
              }
            >
              <InitialsAvatar name={account.name} />
              {!compact && (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{primaryLabel}</span>
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {secondaryLabel}
                    </span>
                  </span>
                  <ChevronUpIcon aria-hidden="true" className="text-muted-foreground" />
                </>
              )}
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={8} className="break-all">
              {primaryLabel}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            align={compact ? "end" : "start"}
            side={compact ? "right" : "top"}
            className="w-60 max-w-(--available-width)"
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="grid gap-0.5 px-2 py-1.5">
                <span className="truncate text-sm font-semibold text-foreground">
                  {primaryLabel}
                </span>
                <span className="truncate text-xs text-muted-foreground">{secondaryLabel}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={signingOut}
                onClick={() => void openSettings()}
                className="cursor-pointer px-2"
              >
                <SettingsIcon aria-hidden="true" />
                {settingsTitle}
              </DropdownMenuItem>
              <DropdownMenuItem
                closeOnClick={false}
                disabled={signingOut}
                onClick={() => void onSignOut()}
                className="cursor-pointer px-2"
              >
                <LogoutIcon aria-hidden="true" />
                {(signingOut ? m.desktopAuthSigningOut : m.desktopAuthSignOut)({}, options)}
              </DropdownMenuItem>
              {error && (
                <p role="alert" className="px-2 py-1 text-xs text-destructive">
                  {error}
                </p>
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </>
  );
}
