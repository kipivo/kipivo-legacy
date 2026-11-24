import { m } from "@kipivo/i18n/messages";
import { Badge } from "@kipivo/ui/components/badge";
import { Button, buttonVariants } from "@kipivo/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@kipivo/ui/components/field";
import { Input } from "@kipivo/ui/components/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kipivo/ui/components/select";
import { Separator } from "@kipivo/ui/components/separator";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useState, type SubmitEvent } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";

type OrgSummary = {
  id: string;
  name: string;
  slug: string;
  createdAt?: string;
};

type OrgMember = {
  id: string;
  userId: string;
  role: string;
  user?: {
    id?: string;
    name?: string | null;
    email?: string | null;
  };
};

type OrgInvitation = {
  id: string;
  organizationId: string;
  email: string;
  role: string | null;
  status: string;
  expiresAt?: string;
  organizationName?: string;
};

type FullOrg = OrgSummary & {
  members: OrgMember[];
  invitations: OrgInvitation[];
};

const inviteRoles = [
  { value: "member", label: "Member" },
  { value: "admin", label: "Admin" },
] as const;

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function OrgsSettings({ accountId }: { accountId: string }) {
  const { refresh } = useAccountSession();
  const nameId = useId();
  const slugId = useId();
  const inviteEmailId = useId();
  const inviteRoleId = useId();

  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [activeOrg, setActiveOrg] = useState<FullOrg | null>(null);
  const [userInvitations, setUserInvitations] = useState<OrgInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string>();
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const [listRes, activeRes, invitesRes] = await Promise.all([
        authRequest("/organization/list"),
        authRequest("/organization/get-full-organization").catch(() => null),
        authRequest("/organization/list-user-invitations").catch(() => null),
      ]);
      const listData = (await listRes.json()) as OrgSummary[] | null;
      setOrgs(Array.isArray(listData) ? listData : []);

      if (activeRes) {
        const activeData = (await activeRes.json()) as FullOrg | null;
        setActiveOrg(activeData && typeof activeData === "object" ? activeData : null);
      } else {
        setActiveOrg(null);
      }

      if (invitesRes) {
        const inviteData = (await invitesRes.json()) as OrgInvitation[] | null;
        setUserInvitations(
          Array.isArray(inviteData) ? inviteData.filter((item) => item.status === "pending") : [],
        );
      } else {
        setUserInvitations([]);
      }
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setErrorMessage("Could not load organizations.");
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createOrg(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = orgName.trim();
    const slug = (orgSlug.trim() || slugify(name)).trim();
    if (!name || !slug) {
      setErrorMessage("Enter a name and URL slug for the organization.");
      return;
    }
    setBusy("create");
    setErrorMessage("");
    setStatusMessage("");
    try {
      const response = await authRequest("/organization/create", {
        body: { name, slug },
      });
      const created = (await response.json()) as OrgSummary;
      await authRequest("/organization/set-active", {
        body: { organizationId: created.id },
      });
      setOrgName("");
      setOrgSlug("");
      setSlugEdited(false);
      setStatusMessage(`Created "${created.name}" and set it as active.`);
      await load();
    } catch (cause) {
      const status = authErrorStatus(cause);
      if (status === 401) await refresh();
      setErrorMessage(
        status === 400 || status === 409
          ? "That slug is already in use or invalid. Choose a different slug."
          : "Could not create the organization.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function setActive(orgId: string | null) {
    if (busy) return;
    setConfirmDelete(undefined);
    setBusy(`active:${orgId ?? "none"}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await authRequest("/organization/set-active", { body: { organizationId: orgId } });
      setStatusMessage(orgId ? "Switched active organization." : "Cleared active organization.");
      await load();
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setErrorMessage("Could not switch the active organization.");
    } finally {
      setBusy(null);
    }
  }

  async function inviteMember(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !activeOrg) return;
    const email = inviteEmail.trim();
    if (!email) return;
    setBusy("invite");
    setErrorMessage("");
    setStatusMessage("");
    try {
      await authRequest("/organization/invite-member", {
        body: {
          email,
          role: inviteRole,
          organizationId: activeOrg.id,
        },
      });
      setInviteEmail("");
      setStatusMessage(`Invitation created for ${email}.`);
      await load();
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setErrorMessage("Could not send the invitation. Verify the email and your permissions.");
    } finally {
      setBusy(null);
    }
  }

  async function respondInvitation(invitationId: string, action: "accept" | "reject") {
    if (busy) return;
    setBusy(`${action}:${invitationId}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await authRequest(`/organization/${action}-invitation`, {
        body: { invitationId },
      });
      setStatusMessage(action === "accept" ? "Joined organization." : "Declined invitation.");
      await load();
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setErrorMessage("Could not update that invitation.");
    } finally {
      setBusy(null);
    }
  }

  async function cancelInvitation(invitationId: string) {
    if (busy) return;
    setBusy(`cancel:${invitationId}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await authRequest("/organization/cancel-invitation", { body: { invitationId } });
      setStatusMessage("Invitation cancelled.");
      await load();
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setErrorMessage("Could not cancel that invitation.");
    } finally {
      setBusy(null);
    }
  }

  async function removeMember(memberIdOrEmail: string) {
    if (busy || !activeOrg) return;
    setBusy(`remove:${memberIdOrEmail}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await authRequest("/organization/remove-member", {
        body: { memberIdOrEmail, organizationId: activeOrg.id },
      });
      setStatusMessage("Member removed.");
      await load();
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setErrorMessage("Could not remove that member.");
    } finally {
      setBusy(null);
    }
  }

  async function leaveOrg(orgId: string) {
    if (busy) return;
    setBusy(`leave:${orgId}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await authRequest("/organization/leave", { body: { organizationId: orgId } });
      setStatusMessage("Left organization.");
      await load();
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setErrorMessage("Could not leave this organization. Owners must transfer or delete it.");
    } finally {
      setBusy(null);
    }
  }

  async function deleteOrg(orgId: string) {
    if (busy) return;
    setBusy(`delete:${orgId}`);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await authRequest("/organization/delete", { body: { organizationId: orgId } });
      setConfirmDelete(undefined);
      setStatusMessage("Organization deleted.");
      await load();
    } catch (cause) {
      if (authErrorStatus(cause) === 401) await refresh();
      setErrorMessage("Could not delete this organization.");
    } finally {
      setBusy(null);
    }
  }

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

  const currentMember = activeOrg?.members.find((item) => item.userId === accountId);
  const canManage = currentMember?.role === "owner" || currentMember?.role === "admin";
  const isOwner = currentMember?.role === "owner";
  const pendingOutgoing = (activeOrg?.invitations ?? []).filter(
    (item) => item.status === "pending",
  );

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h3 className="font-medium">Orgs</h3>
        <p className="mt-1 text-muted-foreground">
          Create shared workspaces, switch your active organization, and invite teammates.
        </p>
      </div>

      {statusMessage && (
        <p role="status" className="text-sm text-foreground">
          {statusMessage}
        </p>
      )}
      {errorMessage && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage}
        </p>
      )}

      {userInvitations.length > 0 && (
        <div className="flex flex-col gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3.5">
          <p className="text-sm font-medium">Pending invitations for you</p>
          <ul className="flex flex-col gap-2">
            {userInvitations.map((invite) => (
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
      )}

      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading organizations…
        </p>
      ) : orgs.length === 0 ? (
        <p className="rounded-xl border bg-muted/35 px-4 py-3 text-sm text-muted-foreground">
          You are not a member of any organization yet. Create one below to collaborate with others.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {orgs.map((org) => {
            const isActive = activeOrg?.id === org.id;
            return (
              <li
                key={org.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{org.name}</span>
                    {isActive && <Badge variant="secondary">Active</Badge>}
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
                      Set active
                    </Button>
                  )}
                  {isActive && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => void setActive(null)}
                    >
                      Use personal
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {activeOrg && (
        <>
          <Separator />
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-medium">{activeOrg.name}</h4>
                <p className="text-xs text-muted-foreground">
                  {activeOrg.members.length} member{activeOrg.members.length === 1 ? "" : "s"}
                  {currentMember ? ` · Your role: ${currentMember.role}` : ""}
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
                    Leave
                  </Button>
                )}
                {isOwner && (
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={busy !== null}
                    onClick={() => setConfirmDelete(activeOrg.id)}
                  >
                    Delete org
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
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            <ul className="flex flex-col gap-2">
              {activeOrg.members.map((member) => (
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
                    <Badge variant="outline">{member.role}</Badge>
                    {canManage && member.userId !== accountId && member.role !== "owner" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => void removeMember(member.id)}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {canManage && (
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
                      onValueChange={(value) =>
                        setInviteRole(value === "admin" ? "admin" : "member")
                      }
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
            )}

            {canManage && pendingOutgoing.length > 0 && (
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
                        <p className="text-xs text-muted-foreground">
                          Role: {invite.role ?? "member"}
                        </p>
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
          </div>
        </>
      )}

      <Separator />
      <form className="flex flex-col gap-3" onSubmit={(e) => void createOrg(e)}>
        <h4 className="font-medium">Create org</h4>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor={nameId}>Org name</FieldLabel>
            <Input
              id={nameId}
              value={orgName}
              onChange={(event) => {
                const next = event.target.value;
                setOrgName(next);
                if (!slugEdited) setOrgSlug(slugify(next));
              }}
              placeholder="Acme Studio"
              required
              maxLength={80}
              disabled={busy !== null}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={slugId}>URL slug</FieldLabel>
            <Input
              id={slugId}
              value={orgSlug}
              onChange={(event) => {
                setSlugEdited(true);
                setOrgSlug(event.target.value);
              }}
              placeholder="acme-studio"
              required
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              maxLength={48}
              disabled={busy !== null}
            />
            <FieldDescription>Lowercase letters, numbers, and hyphens.</FieldDescription>
          </Field>
        </FieldGroup>
        <div>
          <Button type="submit" disabled={busy !== null}>
            {busy === "create" ? "Creating…" : "Create org"}
          </Button>
        </div>
      </form>
    </div>
  );
}
