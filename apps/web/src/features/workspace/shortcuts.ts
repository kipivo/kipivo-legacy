import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { matchesShortcut } from "@kipivo/ui/lib/use-window-shortcut";
import {
  areHotkeysEqual,
  formatForDisplay,
  hasNonModifierKey,
  normalizeHotkey,
  parseKeyboardEvent,
  validateHotkey,
  type HotkeyChord,
} from "@tanstack/hotkeys";

export const defaultBindings = {
  openSettings: ["Mod+Shift+,"],
  createTask: ["Enter"],
  discardDraft: ["Escape"],
  clearTaskSearch: ["Escape"],
  closeDialog: ["Escape"],
} as const satisfies Record<string, readonly HotkeyChord[]>;

export type ShortcutAction = keyof typeof defaultBindings;
export type ShortcutBindings = Record<ShortcutAction, readonly HotkeyChord[]>;

export const commands = {
  openSettings: {
    label: m.desktopShortcutOpenSettings,
    description: m.shortcutOpenSettingsDescription,
    scope: "workspace",
  },
  createTask: {
    label: m.shortcutCreateTask,
    description: m.shortcutCreateTaskDescription,
    scope: "quickAdd",
  },
  discardDraft: {
    label: m.shortcutDiscardDraft,
    description: m.shortcutDiscardDraftDescription,
    scope: "quickAdd",
  },
  clearTaskSearch: {
    label: m.shortcutClearTaskSearch,
    description: m.shortcutClearTaskSearchDescription,
    scope: "boardSearch",
  },
  closeDialog: {
    label: m.shortcutCloseDialog,
    description: m.shortcutCloseDialogDescription,
    scope: "dialog",
  },
} as const satisfies Record<
  ShortcutAction,
  { label: () => string; description: () => string; scope: string }
>;

const shortcutGroups = [
  { id: "workspace", title: m.shortcutGroupWorkspace, actions: ["openSettings"] },
  {
    id: "board",
    title: m.workbenchBoard,
    actions: ["createTask", "discardDraft", "clearTaskSearch"],
  },
  { id: "dialogs", title: m.shortcutGroupDialogs, actions: ["closeDialog"] },
] as const satisfies ReadonlyArray<{
  id: string;
  title: () => string;
  actions: readonly ShortcutAction[];
}>;

export function matchesUserShortcut(event: KeyboardEvent, shortcuts: readonly HotkeyChord[]) {
  return shortcuts.some((shortcut) => matchesShortcut(event, shortcut));
}

export function isShortcut(value: unknown): value is HotkeyChord {
  if (typeof value !== "string") return false;
  const result = validateHotkey(value);
  return result.valid && !result.warnings.length && hasNonModifierKey(value);
}

const actions = Object.keys(commands) as ShortcutAction[];

export function usesDefaultShortcuts(action: ShortcutAction, keys: readonly HotkeyChord[]) {
  const defaults: readonly HotkeyChord[] = defaultBindings[action];
  return (
    keys.length === defaults.length &&
    defaults.every((key, index) => areHotkeysEqual(key, keys[index]!))
  );
}

export function recordShortcut(
  event: KeyboardEvent,
  action: ShortcutAction,
  bindings: ShortcutBindings,
): HotkeyChord | undefined {
  const parsed = parseKeyboardEvent(event);
  if (
    !hasNonModifierKey(parsed) ||
    event.getModifierState("AltGraph") ||
    ["Dead", "Process", "Unidentified"].includes(event.key)
  )
    return;
  const commandKey = parsed.ctrl || parsed.alt || parsed.meta;
  const contextKey =
    parsed.key === "Escape" || (parsed.key === "Enter" && commands[action].scope === "quickAdd");
  if (!commandKey && !contextKey && !/^F(?:[1-9]|1\d|2[0-4])$/.test(event.key)) return;
  // Shift+comma can arrive as either "," or "<" depending on the keyboard layout.
  for (const id of actions) {
    const known = [...bindings[id], ...defaultBindings[id]].find((key) =>
      matchesShortcut(event, key),
    );
    if (known) return known;
  }
  const chord = normalizeHotkey(parsed);
  if (isShortcut(chord)) return chord;
}

export function bindingConflict(
  bindings: ShortcutBindings,
  action: ShortcutAction,
  chord: HotkeyChord,
) {
  return actions.find(
    (other) =>
      commands[other].scope === commands[action].scope &&
      bindings[other].some((key) => areHotkeysEqual(key, chord)),
  );
}

function searchText(value: string) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("command", "cmd")
    .replaceAll("⌘", " cmd ")
    .replaceAll("control", "ctrl")
    .replaceAll("⇧", " shift ")
    .replaceAll("option", "alt")
    .replaceAll("⌥", " alt ")
    .replaceAll("↵", "enter")
    .replaceAll("⌃", " ctrl ");
}

export function findShortcuts(query: string, bindings: ShortcutBindings, locale: Locale) {
  const words = searchText(query)
    .split(/[\s+]+/)
    .filter(Boolean);
  return shortcutGroups.flatMap((group) => {
    const title = group.title({}, { locale });
    const actions = group.actions
      .map((id) => ({
        id,
        label: commands[id].label({}, { locale }),
        description: commands[id].description({}, { locale }),
      }))
      .filter(({ id, label, description }) => {
        if (!words.length) return true;
        const keys = bindings[id].flatMap((key) => [
          key,
          formatForDisplay(key),
          formatForDisplay(key, { separatorToken: "" }),
        ]);
        const text = searchText([title, label, description, ...keys].join(" "));
        return words.every((word) => text.includes(word));
      });
    return actions.length ? [{ id: group.id, title, actions }] : [];
  });
}
