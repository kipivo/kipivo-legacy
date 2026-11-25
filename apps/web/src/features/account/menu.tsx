import { LogoutIcon } from "@kipivo/ui/icons";
import { Badge } from "@kipivo/ui/components/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@kipivo/ui/components/dropdown-menu";
import { Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useRef, useState, type ComponentProps, type ReactElement } from "react";
import {
  accountDestinations,
  destinationLink,
  visibleDestinations,
} from "@/features/workspace/destinations";
import type { CurrentAccount } from "./client";
import { authRequest } from "./auth-client";
import { roleLabel } from "./access-labels";
import { useAccountSession } from "./session";

const PersonalSettingsDialog = lazy(() =>
  import("@/features/settings/personal-settings").then(({ PersonalSettingsDialog }) => ({
    default: PersonalSettingsDialog,
  })),
);

export default function UserMenu({
  account,
  trigger,
  side,
  align,
}: {
  account: CurrentAccount;
  trigger: ReactElement;
} & Pick<ComponentProps<typeof DropdownMenuContent>, "side" | "align">) {
  const { session, clearSession, refresh } = useAccountSession();
  const navigate = useNavigate();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState(false);

  const label = account.settings.menuLabel;

  async function signOut() {
    setError(false);
    setSigningOut(true);
    try {
      await authRequest("/sign-out", { body: {} });
      await navigate({ to: "/", replace: true });
      clearSession();
    } catch {
      setError(true);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <>
      <DropdownMenu
        onOpenChange={(open) => {
          if (open) {
            setError(false);
            void refresh();
          }
        }}
      >
        <DropdownMenuTrigger ref={triggerRef} render={trigger} aria-label="Account menu" />
        <DropdownMenuContent side={side} align={align} className="w-64 max-w-(--available-width)">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="grid gap-1 px-2 py-2">
              <span className="truncate text-sm font-semibold text-foreground">
                {account[label]}
              </span>
              <span className="truncate">{label === "name" ? account.email : account.name}</span>
              <Badge variant="secondary" className="mt-1 w-fit">
                {roleLabel[account.role]}
              </Badge>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {visibleDestinations(accountDestinations, account.permissions).map((destination) => {
              const settings = destination.to === "/settings";
              return (
                <DropdownMenuItem
                  key={destination.to}
                  render={settings ? undefined : <Link {...destinationLink(destination)} />}
                  onClick={settings ? () => setSettingsOpen(true) : undefined}
                  className="cursor-pointer px-2"
                >
                  <destination.icon strokeWidth={2} aria-hidden="true" />
                  {destination.label}
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              closeOnClick={false}
              disabled={signingOut}
              onClick={() => void signOut()}
              className="cursor-pointer px-2"
            >
              <LogoutIcon strokeWidth={2} aria-hidden="true" />
              {signingOut ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
            {error && (
              <p role="alert" className="px-2 py-1 text-xs text-destructive">
                Unable to sign out. Try again.
              </p>
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {settingsOpen && session.status === "signed-in" && (
        <Suspense>
          <PersonalSettingsDialog
            key={account.id}
            account={account}
            sessionId={session.sessionId}
            onClose={() => setSettingsOpen(false)}
            finalFocus={triggerRef}
          />
        </Suspense>
      )}
    </>
  );
}
