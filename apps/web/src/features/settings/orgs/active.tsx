import { m } from "@kipivo/i18n/messages";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import { Separator } from "@kipivo/ui/components/separator";
import { Link } from "@tanstack/react-router";
import { authRequest } from "@/features/account/auth-client";

import { OutgoingInvitations, useInvitationDraft } from "./outgoing-invitations";
import { OrganizationMembers } from "./members";
import { organizationRoleLabel } from "./role-label";
import type { FullOrg } from "./types";
import type { OrganizationActions } from "./use-organizations";

export function ActiveOrganization({
  activeOrg,
  accountId,
  actions,
  confirmDelete,
  setConfirmDelete,
}: {
  activeOrg: FullOrg | null;
  accountId: string;
  actions: OrganizationActions;
  confirmDelete: string | undefined;
  setConfirmDelete: (id: string | undefined) => void;
}) {
  const { busy, run } = actions;
  const invitationDraft = useInvitationDraft();

  async function leaveOrg(orgId: string) {
    await run(
      `leave:${orgId}`,
      async () => {
        await authRequest("/organization/leave", { body: { organizationId: orgId } });
        return m.settingsOrgLeft;
      },
      () => m.settingsOrgLeaveFailed,
    );
  }

  async function deleteOrg(orgId: string) {
    await run(
      `delete:${orgId}`,
      async () => {
        await authRequest("/organization/delete", { body: { organizationId: orgId } });
        setConfirmDelete(undefined);
        return m.settingsOrgDeleted;
      },
      () => m.settingsOrgDeleteFailed,
    );
  }

  if (!activeOrg) return null;

  const currentMember = activeOrg.members.find((item) => item.userId === accountId);
  const canManage = currentMember?.role === "owner" || currentMember?.role === "admin";
  const isOwner = currentMember?.role === "owner";

  return (
    <>
      <Separator />
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-medium">{activeOrg.name}</h4>
            <p className="text-xs text-muted-foreground">
              {m.settingsOrgMemberCount({ count: activeOrg.members.length })}
              {currentMember && (
                <> · {m.settingsOrgYourRole({ role: organizationRoleLabel(currentMember.role) })}</>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/workbench"
              search={{ orgId: activeOrg.id }}
              reloadDocument
              className={buttonVariants({ size: "sm", variant: "outline" })}
            >
              {m.workbenchOpenTeamBoard()}
            </Link>
            {!isOwner && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void leaveOrg(activeOrg.id)}
              >
                {m.settingsOrgLeave()}
              </Button>
            )}
            {isOwner && (
              <Button
                size="sm"
                variant="destructive"
                disabled={busy !== null}
                onClick={() => setConfirmDelete(activeOrg.id)}
              >
                {m.settingsOrgDelete()}
              </Button>
            )}
          </div>
        </div>

        {isOwner && confirmDelete === activeOrg.id && (
          <div className="grid gap-2 rounded-lg border border-destructive/30 p-3 text-sm">
            <p role="alert">{m.orgDeleteWithBoard()}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="destructive"
                disabled={busy !== null}
                onClick={() => void deleteOrg(activeOrg.id)}
              >
                {m.orgConfirmDelete()}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => setConfirmDelete(undefined)}
              >
                {m.actionCancel()}
              </Button>
            </div>
          </div>
        )}

        <OrganizationMembers
          organization={activeOrg}
          accountId={accountId}
          canManage={canManage}
          actions={actions}
        />
        {canManage && (
          <OutgoingInvitations organization={activeOrg} draft={invitationDraft} actions={actions} />
        )}
      </div>
    </>
  );
}
