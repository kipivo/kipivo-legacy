import { m } from "@kipivo/i18n/messages";
import { useLocale } from "@/store/locale";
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

import { organizationRoleLabel } from "./role-label";
import type { FullOrg } from "./types";
import type { OrganizationActions } from "./use-organizations";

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
  const { locale } = useLocale();
  const inviteRoles = [
    { value: "member", label: m.settingsOrgMember() },
    { value: "admin", label: m.settingsOrgAdmin() },
  ] as const;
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
        return () => m.settingsOrgInviteCreated({ email });
      },
      () => m.settingsOrgInvitationSendFailed,
    );
  }

  async function cancelInvitation(invitationId: string) {
    await run(
      `cancel:${invitationId}`,
      async () => {
        await authRequest("/organization/cancel-invitation", { body: { invitationId } });
        return m.settingsOrgInvitationCancelled;
      },
      () => m.settingsOrgInvitationCancelFailed,
    );
  }

  return (
    <>
      <form
        className="flex flex-col gap-3 rounded-xl border p-3.5"
        onSubmit={(e) => void inviteMember(e)}
      >
        <p className="text-sm font-medium">{m.settingsOrgInviteMember()}</p>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Field>
            <FieldLabel htmlFor={inviteEmailId}>{m.settingsEmail()}</FieldLabel>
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
            <FieldLabel htmlFor={inviteRoleId}>{m.settingsOrgRole()}</FieldLabel>
            <Select
              value={inviteRole}
              items={inviteRoles}
              onValueChange={(value) => setInviteRole(value === "admin" ? "admin" : "member")}
              disabled={busy !== null}
            >
              <SelectTrigger id={inviteRoleId} className="min-w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent lang={locale} align="start" alignItemWithTrigger={false}>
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
            {busy === "invite" ? m.settingsOrgInviting() : m.settingsOrgInviteSend()}
          </Button>
        </div>
      </form>

      {pendingOutgoing.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium text-muted-foreground">
            {m.settingsOrgInvitationsPending()}
          </p>
          <ul className="flex flex-col gap-2">
            {pendingOutgoing.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{invite.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {m.settingsOrgRoleLabel({
                      role: organizationRoleLabel(invite.role ?? "member"),
                    })}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void copyInviteLink(invite.id)}
                  >
                    {copiedInviteId === invite.id
                      ? m.settingsOrgInvitationLinkCopied()
                      : m.settingsOrgInvitationCopyLink()}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => void cancelInvitation(invite.id)}
                  >
                    {m.actionCancel()}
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
