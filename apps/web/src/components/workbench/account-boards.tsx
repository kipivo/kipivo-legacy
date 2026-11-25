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
type Organizations =
  | { status: "loading" }
  | { status: "ready"; list: z.output<typeof organizationList> }
  | { status: "failed" };

export function AccountBoards({
  accountId,
  orgId,
  onSelect,
}: {
  accountId: string;
  orgId?: string;
  onSelect(orgId?: string): void;
}) {
  const [teams, setTeams] = useState<Organizations>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void authRequest("/organization/list", { signal: controller.signal })
      .then(async (response) => {
        const list = organizationList.parse(await response.json());
        if (!controller.signal.aborted) setTeams({ status: "ready", list });
      })
      .catch(() => {
        if (!controller.signal.aborted) setTeams({ status: "failed" });
      });
    return () => controller.abort();
  }, [attempt]);

  const organizations = teams.status === "ready" ? teams.list : [];
  const team = organizations.find(({ id }) => id === orgId);
  const items = [
    { value: "personal", label: m.workbenchPersonalBoard() },
    ...organizations.map(({ id, name }) => ({ value: `org:${id}`, label: name })),
  ];
  if (orgId && !team) items.push({ value: `org:${orgId}`, label: m.workbenchTeamBoard() });

  const scope = (
    <div
      aria-busy={teams.status === "loading"}
      className="flex min-h-9 min-w-0 max-w-full flex-wrap items-center gap-2 pointer-coarse:min-h-11"
    >
      {items.length > 1 ? (
        <Select
          items={items}
          value={orgId ? `org:${orgId}` : "personal"}
          onValueChange={(value) => {
            if (value === "personal") {
              onSelect();
            } else {
              const selected = organizations.find(({ id }) => `org:${id}` === value);
              if (selected) onSelect(selected.id);
            }
          }}
        >
          <SelectTrigger
            aria-label={m.workbenchChooseBoard()}
            className="max-w-[min(100%,12rem)] sm:max-w-[min(100%,16rem)] [&_[data-slot=select-value]]:block [&_[data-slot=select-value]]:truncate"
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
      ) : (
        <span className="text-sm text-muted-foreground">{m.workbenchPersonalBoard()}</span>
      )}
      {teams.status === "failed" && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setTeams({ status: "loading" });
            setAttempt((current) => current + 1);
          }}
        >
          {m.workbenchRetryTeams()}
        </Button>
      )}
    </div>
  );

  return orgId ? (
    <TeamBoard key={orgId} orgId={orgId} accountId={accountId} name={team?.name} scope={scope} />
  ) : (
    <PersonalBoard id={accountId} scope={scope} />
  );
}
