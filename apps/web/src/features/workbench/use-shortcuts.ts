import type { BoardShortcutMatcher } from "@kipivo/workbench";
import { matchesUserShortcut } from "@/features/workspace/shortcuts";
import { useWorkspaceShortcuts } from "@/store/shortcuts";

export function useBoardShortcuts(): BoardShortcutMatcher {
  const { bindings } = useWorkspaceShortcuts();
  return (action, event) => matchesUserShortcut(event, bindings[action]);
}
