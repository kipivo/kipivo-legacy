import { useCallback, useEffect, useState } from "react";
import { authErrorStatus, authRequest } from "@/features/account/auth-client";
import { useAccountSession } from "@/features/account/session";

import type { FullOrg, OrgInvitation, OrgSummary } from "./types";

export type OrganizationActions = {
  busy: string | null;
  run: (
    action: string,
    operation: () => Promise<string>,
    failure: string | ((status: number | undefined) => string),
  ) => Promise<void>;
  setErrorMessage: (message: string) => void;
};

export function useOrganizations() {
  const { refresh } = useAccountSession();
  const [orgs, setOrgs] = useState<OrgSummary[]>([]);
  const [activeOrg, setActiveOrg] = useState<FullOrg | null>(null);
  const [userInvitations, setUserInvitations] = useState<OrgInvitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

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

  const run: OrganizationActions["run"] = async (action, operation, failure) => {
    if (busy) return;
    setBusy(action);
    setErrorMessage("");
    setStatusMessage("");
    try {
      setStatusMessage(await operation());
      await load();
    } catch (cause) {
      const status = authErrorStatus(cause);
      if (status === 401) await refresh();
      setErrorMessage(typeof failure === "string" ? failure : failure(status));
    } finally {
      setBusy(null);
    }
  };

  const actions: OrganizationActions = { busy, run, setErrorMessage };
  return { orgs, activeOrg, userInvitations, loading, statusMessage, errorMessage, actions };
}
