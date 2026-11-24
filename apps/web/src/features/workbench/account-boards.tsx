import { m } from "@kipivo/i18n/messages";
import { Button } from "@kipivo/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kipivo/ui/components/select";
import { useEffect, useState } from "react";
import { z } from "zod";
import { authRequest } from "@/features/account/auth-client";
import { PersonalBoard } from "./personal-board";
import { TeamBoard } from "./team-board";

const organizationList = z.array(z.object({ id: z.string(), name: z.string() }));

export function AccountBoards({
  accountId,
  orgId,
  onSelect,
}: {
  accountId: string;
  orgId?: string;
  onSelect(orgId?: string): void;
}) {
  const [organizations, setOrganizations] = useState<z.output<typeof organizationList>>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void authRequest("/organization/list", { signal: controller.signal })
      .then(async (response) => {
        const list = organizationList.parse(await response.json());
        if (!controller.signal.aborted) setOrganizations(list);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  const team = organizations.find(({ id }) => id === orgId);
  const items = [
    { value: "personal", label: m.workbenchPersonalBoard() },
    ...organizations.map(({ id, name }) => ({ value: `org:${id}`, label: name })),
  ];
  if (orgId && !team) items.push({ value: `org:${orgId}`, label: m.workbenchTeamBoard() });

  return (
    <>
      {(organizations.length > 0 || orgId || failed) && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          {(organizations.length > 0 || orgId) && (
            <Select
              items={items}
              value={orgId ? `org:${orgId}` : "personal"}
              onValueChange={(value) =>
                onSelect(organizations.find(({ id }) => `org:${id}` === value)?.id)
              }
            >
              <SelectTrigger
                aria-label={m.workbenchChooseBoard()}
                className="max-w-full sm:max-w-80"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {items.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {failed && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setFailed(false);
                setAttempt((current) => current + 1);
              }}
            >
              {m.workbenchRetryTeams()}
            </Button>
          )}
        </div>
      )}
      {orgId ? (
        <TeamBoard key={orgId} orgId={orgId} accountId={accountId} name={team?.name} />
      ) : (
        <PersonalBoard id={accountId} />
      )}
    </>
  );
}
