import { useMemo, useSyncExternalStore } from "react";
import { useAccountSession } from "@/features/account/session";
import {
  bindingConflict,
  defaultBindings,
  isShortcut,
  usesDefaultShortcuts,
  type ShortcutAction,
  type ShortcutBindings,
} from "@/features/workspace/shortcuts";
import type { HotkeyChord } from "@tanstack/hotkeys";

const changeEvent = "kipivo-shortcuts-changed";

export type ShortcutChangeError =
  | { reason: "duplicate" | "signIn" | "storage" }
  | { reason: "conflict"; action: ShortcutAction };

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  window.addEventListener(changeEvent, notify);
  return () => {
    window.removeEventListener("storage", notify);
    window.removeEventListener(changeEvent, notify);
  };
}

function read(key: string | null) {
  try {
    return key && localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readBindings(raw: string | null): ShortcutBindings {
  if (!raw) return defaultBindings;
  try {
    const saved = JSON.parse(raw);
    const bindings: ShortcutBindings = { ...defaultBindings };
    for (const action of Object.keys(defaultBindings) as ShortcutAction[]) {
      const savedKeys: unknown = saved?.[action];
      if (Array.isArray(savedKeys) && savedKeys.every(isShortcut)) bindings[action] = savedKeys;
    }
    return bindings;
  } catch {
    return defaultBindings;
  }
}

export function useWorkspaceShortcuts() {
  const { session } = useAccountSession();
  const storageKey =
    session.status === "signed-in" ? `kipivo-shortcuts:${session.account.id}` : null;
  const raw = useSyncExternalStore(
    subscribe,
    () => read(storageKey),
    () => null,
  );
  const bindings = useMemo(() => readBindings(raw), [raw]);

  function change(
    action: ShortcutAction,
    ...[operation, chord]: ["add" | "remove", HotkeyChord] | ["reset"]
  ): ShortcutChangeError | undefined {
    if (!storageKey) return { reason: "signIn" };
    const current = readBindings(read(storageKey));
    const existing = current[action];
    let next: readonly HotkeyChord[];
    if (operation === "remove") {
      next = existing.filter((key) => key !== chord);
    } else {
      const adding = operation === "add";
      const proposed = adding ? [chord] : defaultBindings[action];
      const occupied = adding ? current : { ...current, [action]: [] };
      for (const key of proposed) {
        const conflict = bindingConflict(occupied, action, key);
        if (conflict === action) return { reason: "duplicate" };
        if (conflict) return { reason: "conflict", action: conflict };
      }
      next = adding ? [...existing, ...proposed] : proposed;
    }
    try {
      const updated = { ...current, [action]: next };
      const overrides = Object.fromEntries(
        Object.entries(updated).filter(
          ([id, keys]) => !usesDefaultShortcuts(id as ShortcutAction, keys),
        ),
      );
      if (Object.keys(overrides).length)
        localStorage.setItem(storageKey, JSON.stringify(overrides));
      else localStorage.removeItem(storageKey);
    } catch {
      return { reason: "storage" };
    }
    window.dispatchEvent(new Event(changeEvent));
  }
  return { bindings, change };
}
