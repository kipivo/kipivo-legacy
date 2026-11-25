import { Button } from "@kipivo/ui/components/button";
import { Field, FieldLabel } from "@kipivo/ui/components/field";
import { Input } from "@kipivo/ui/components/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kipivo/ui/components/select";
import { useId, useState, type SubmitEvent } from "react";
import { authRequest } from "@/features/account/auth-client";

import type { FullOrg } from "./types";
import type { OrganizationActions } from "./use-organizations";

const inviteRoles = [
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
] as const;

// Keep the draft and copy feedback while the organization or its permissions change.
export function useInvitationDraft() {
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  async function copyInviteLink(invitationId: string) {
    if (typeof window === "undefined") return;
    const link = `${window.location.origin}/invitations/${encodeURIComponent(invitationId)}`;
    await navigator.clipboard.writeText(link);
    setCopiedInviteId(invitationId);
    setTimeout(
      () => setCopiedInviteId((current) => (current === invitationId ? null : current)),
      2000,
    );
  }

  return { inviteEmail, setInviteEmail, inviteRole, setInviteRole, copiedInviteId, copyInviteLink };
}

export function OutgoingInvitations({
  organization,
  draft: { inviteEmail, setInviteEmail, inviteRole, setInviteRole, copiedInviteId, copyInviteLink },
  actions: { busy, run },
}: {
  organization: FullOrg;
  draft: ReturnType<typeof useInvitationDraft>;
  actions: OrganizationActions;
}) {
  const inviteEmailId = useId();
  const inviteRoleId = useId();

  const pendingOutgoing = (organization.invitations ?? []).filter(
    (item) => item.status === "pending",
  );

  async function inviteMember(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const email = inviteEmail.trim();
    if (!email) return;
    await run(
      "invite",
      async () => {
        await authRequest("/organization/invite-member", {
          body: { email, role: inviteRole, organizationId: organization.id },
        });
        setInviteEmail("");
        return `Invitation created for ${email}.`;
      },
      "Could not send the invitation. Verify the email and your permissions.",
    );
  }

  async function cancelInvitation(invitationId: string) {
    await run(
      `cancel:${invitationId}`,
      async () => {
        await authRequest("/organization/cancel-invitation", { body: { invitationId } });
        return "Invitation cancelled.";
      },
      "Could not cancel that invitation.",
    );
  }

  return (
    <>
      <form
        className="flex flex-col gap-3 rounded-xl border p-3.5"
        onSubmit={(e) => void inviteMember(e)}
      >
        <p className="text-sm font-medium">Invite member</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Field>
            <FieldLabel htmlFor={inviteEmailId}>Email address</FieldLabel>
            <Input
              id={inviteEmailId}
              type="email"
              value={inviteEmail}
              onChange={(event) => setInviteEmail(event.target.value)}
              placeholder="teammate@example.com"
              required
              disabled={busy !== null}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={inviteRoleId}>Role</FieldLabel>
            <Select
              value={inviteRole}
              items={inviteRoles}
              onValueChange={(value) => setInviteRole(value === "admin" ? "admin" : "member")}
              disabled={busy !== null}
            >
              <SelectTrigger id={inviteRoleId} className="min-w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="start" alignItemWithTrigger={false}>
                <SelectGroup>
                  {inviteRoles.map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>
        <div>
          <Button type="submit" size="sm" disabled={busy !== null}>
            {busy === "invite" ? "Inviting…" : "Send invitation"}
          </Button>
        </div>
      </form>

      {pendingOutgoing.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted-foreground">Pending invitations</p>
          <ul className="flex flex-col gap-2">
            {pendingOutgoing.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{invite.email}</p>
                  <p className="text-xs text-muted-foreground">Role: {invite.role ?? "member"}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void copyInviteLink(invite.id)}
                  >
                    {copiedInviteId === invite.id ? "Copied link" : "Copy link"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => void cancelInvitation(invite.id)}
                  >
                    Cancel
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
