import { m } from "@kipivo/i18n/messages";
import { BoardView } from "@kipivo/workbench";
import { useCallback, type ReactNode } from "react";
import { accountClient } from "@/features/account/client";
import { useLocale } from "@/store/locale";
import { BoardLoading } from "./board-loading";
import { BoardHeader } from "./board-header";
import { useRemoteBoard, type BoardSnapshot } from "@/features/workbench/use-remote-board";
import { useBoardShortcuts } from "@/features/workbench/use-shortcuts";
import { localCheckDetails } from "./local-check";

export function TeamBoard({
  orgId,
  accountId,
  name,
  scope,
}: {
  orgId: string;
  accountId: string;
  name?: string;
  scope: ReactNode;
}) {
  const { locale } = useLocale();
  const matchesShortcut = useBoardShortcuts();
  const load = useCallback(
    async (signal?: AbortSignal) => (await accountClient()).orgs.board.get({ orgId }, { signal }),
    [orgId],
  );
  const save = async (snapshot: BoardSnapshot, signal: AbortSignal) =>
    (await accountClient()).orgs.board.update({ orgId, ...snapshot }, { signal });
  const watch = useCallback(
    async (revision: number, signal: AbortSignal) =>
      (await accountClient()).orgs.board.watch({ orgId, revision }, { signal }),
    [orgId],
  );
  const model = useRemoteBoard({
    load,
    save,
    watch,
    messages: {
      load: m.workbenchTeamLoadFailed(),
      save: m.workbenchTeamSaveFailed(),
      conflict: m.workbenchTeamConflict(),
      unavailable: m.workbenchTeamUnavailable(),
    },
  });

  return (
    <BoardView
      key={model.accessVersion}
      matchesShortcut={matchesShortcut}
      renderTaskDetails={localCheckDetails(["team", accountId, orgId])}
      locale={locale}
      description={name ? m.workbenchTeamSharedWith({ name }) : m.workbenchTeamStorage()}
      model={model}
      loading={<BoardLoading locale={locale} />}
      renderHeader={(props) => <BoardHeader {...props} scope={scope} />}
    />
  );
}
