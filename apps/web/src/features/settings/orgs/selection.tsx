import { m } from "@kipivo/i18n/messages";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import { authRequest } from "@/features/account/auth-client";

import type { OrgSummary } from "./types";
import type { OrganizationActions } from "./use-organizations";

export function OrganizationSelection({
  orgs,
  activeOrgId,
  loading,
  actions: { busy, run },
  onSwitch,
}: {
  orgs: OrgSummary[];
  activeOrgId: string | undefined;
  loading: boolean;
  actions: OrganizationActions;
  onSwitch: () => void;
}) {
  async function setActive(orgId: string | null) {
    if (busy) return;
    onSwitch();
    await run(
      `active:${orgId ?? "none"}`,
      async () => {
        await authRequest("/organization/set-active", { body: { organizationId: orgId } });
        return orgId ? m.settingsOrgSwitched : m.settingsOrgCleared;
      },
      () => m.settingsOrgSwitchFailed,
    );
  }

  return loading ? (
    <p role="status" className="text-sm text-muted-foreground">
      {m.settingsOrgsLoading()}
    </p>
  ) : orgs.length === 0 ? (
    <p className="rounded-xl border bg-muted/35 px-4 py-3 text-sm text-muted-foreground">
      {m.settingsOrgsEmpty()}
    </p>
  ) : (
    <ul className="flex flex-col gap-2">
      {orgs.map((org) => {
        const isActive = activeOrgId === org.id;
        return (
          <li
            key={org.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate font-medium">{org.name}</span>
                {isActive && <Badge variant="secondary">{m.settingsOrgActive()}</Badge>}
              </div>
              <p className="truncate font-mono text-xs text-muted-foreground">{org.slug}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!isActive && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void setActive(org.id)}
                >
                  {m.settingsOrgSetActive()}
                </Button>
              )}
              {isActive && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => void setActive(null)}
                >
                  {m.settingsOrgUsePersonal()}
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
