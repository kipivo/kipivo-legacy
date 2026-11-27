import { m } from "@kipivo/i18n/messages";
import { Badge } from "@kipivo/ui/components/badge";
import { Button } from "@kipivo/ui/components/button";
import { authRequest } from "@/features/account/auth-client";

import { organizationRoleLabel } from "./role-label";
import type { FullOrg } from "./types";
import type { OrganizationActions } from "./use-organizations";

export function OrganizationMembers({
  organization,
  accountId,
  canManage,
  actions: { busy, run },
}: {
  organization: FullOrg;
  accountId: string;
  canManage: boolean;
  actions: OrganizationActions;
}) {
  async function removeMember(memberIdOrEmail: string) {
    await run(
      `remove:${memberIdOrEmail}`,
      async () => {
        await authRequest("/organization/remove-member", {
          body: { memberIdOrEmail, organizationId: organization.id },
        });
        return m.settingsOrgMemberRemoved;
      },
      () => m.settingsOrgMemberRemoveFailed,
    );
  }

  return (
    <ul className="flex flex-col gap-2">
      {organization.members.map((member) => (
        <li
          key={member.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 px-3 py-2 text-sm"
        >
          <div className="min-w-0">
            <p className="truncate font-medium">
              {member.user?.name || member.user?.email || member.userId}
            </p>
            {member.user?.email && (
              <p className="truncate text-xs text-muted-foreground">{member.user.email}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline">{organizationRoleLabel(member.role)}</Badge>
            {canManage && member.userId !== accountId && member.role !== "owner" && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => void removeMember(member.id)}
              >
                {m.settingsRemove()}
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
