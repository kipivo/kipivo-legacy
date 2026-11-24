import { m } from "@kipivo/i18n/messages";
import { BoardView } from "@kipivo/workbench";
import { useCallback } from "react";
import { accountClient } from "@/features/account/client";
import { useLocale } from "@/features/i18n/locale";
import { useRemoteBoard, type BoardSnapshot } from "./use-remote-board";
import { localCheckDetails } from "./local-check";

export function TeamBoard({
  orgId,
  accountId,
  name,
}: {
  orgId: string;
  accountId: string;
  name?: string;
}) {
  const locale = useLocale();
  const load = useCallback(
    async (signal?: AbortSignal) => (await accountClient()).orgs.board.get({ orgId }, { signal }),
    [orgId],
  );
  const save = async (snapshot: BoardSnapshot) =>
    (await accountClient()).orgs.board.update({ orgId, ...snapshot });
  const model = useRemoteBoard({
    clearOnAccessLoss: true,
    load,
    save,
    messages: {
      load: m.workbenchTeamLoadFailed(),
      save: m.workbenchTeamSaveFailed(),
      conflict: m.workbenchTeamConflict(),
      unavailable: m.workbenchTeamUnavailable(),
    },
  });

  return (
    <BoardView
      renderTaskDetails={localCheckDetails(["team", accountId, orgId])}
      locale={locale}
      description={name ? m.workbenchTeamSharedWith({ name }) : m.workbenchTeamStorage()}
      model={model}
    />
  );
}
