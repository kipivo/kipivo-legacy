import { Separator } from "@kipivo/ui/components/separator";
import { useState } from "react";
import { ActiveOrganization } from "./active";
import { CreateOrganization } from "./create";
import { IncomingInvitations } from "./incoming-invitations";
import { OrganizationSelection } from "./selection";
import { useOrganizations } from "./use-organizations";

export function OrgsSettings({ accountId }: { accountId: string }) {
  const { orgs, activeOrg, userInvitations, loading, statusMessage, errorMessage, actions } =
    useOrganizations();
  const [confirmDelete, setConfirmDelete] = useState<string>();

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h3 className="font-medium">Organizations</h3>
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

      <IncomingInvitations invitations={userInvitations} actions={actions} />
      <OrganizationSelection
        orgs={orgs}
        activeOrgId={activeOrg?.id}
        loading={loading}
        actions={actions}
        onSwitch={() => setConfirmDelete(undefined)}
      />
      <ActiveOrganization
        activeOrg={activeOrg}
        accountId={accountId}
        actions={actions}
        confirmDelete={confirmDelete}
        setConfirmDelete={setConfirmDelete}
      />
      <Separator />
      <CreateOrganization actions={actions} />
    </div>
  );
}
