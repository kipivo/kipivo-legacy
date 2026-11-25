import { Button } from "@kipivo/ui/components/button";
import { authRequest } from "@/features/account/auth-client";

import type { OrgInvitation } from "./types";
import type { OrganizationActions } from "./use-organizations";

export function IncomingInvitations({
  invitations,
  actions: { busy, run },
}: {
  invitations: OrgInvitation[];
  actions: OrganizationActions;
}) {
  async function respondInvitation(invitationId: string, action: "accept" | "reject") {
    await run(
      `${action}:${invitationId}`,
      async () => {
        await authRequest(`/organization/${action}-invitation`, { body: { invitationId } });
        return action === "accept" ? "Joined organization." : "Declined invitation.";
      },
      "Could not update that invitation.",
    );
  }

  if (invitations.length === 0) return null;

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
      <p className="text-sm font-medium">Pending invitations for you</p>
      <ul className="flex flex-col gap-2">
        {invitations.map((invite) => (
          <li
            key={invite.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-sm"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">
                {invite.organizationName ?? invite.organizationId}
              </p>
              <p className="text-xs text-muted-foreground">Role: {invite.role ?? "member"}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                disabled={busy !== null}
                onClick={() => void respondInvitation(invite.id, "accept")}
              >
                Accept
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void respondInvitation(invite.id, "reject")}
              >
                Decline
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
