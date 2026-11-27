import type { HotkeyChord } from "@tanstack/hotkeys";

export const bindings = {
  openSettings: "Mod+,",
  searchSettings: "Mod+F",
  clearSearch: "Escape",
  closeSettings: "Mod+W",
} as const satisfies Record<string, HotkeyChord>;
