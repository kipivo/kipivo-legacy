import {
  formatHotkey,
  matchesKeyboardEvent,
  parseHotkey,
  type HotkeyChord,
} from "@tanstack/hotkeys";
import { useEffect, useEffectEvent } from "react";

export function ariaShortcut(shortcut: HotkeyChord) {
  return formatHotkey(parseHotkey(shortcut));
}

export function matchesShortcut(event: KeyboardEvent, shortcut: HotkeyChord) {
  if (event.defaultPrevented || event.repeat) return false;
  const chord = parseHotkey(shortcut);
  // Window commands require the exact modifiers, including Shift on a punctuation key.
  return event.shiftKey === chord.shift && matchesKeyboardEvent(event, chord);
}

export function useWindowShortcut(
  shortcut: HotkeyChord | readonly HotkeyChord[],
  action: () => void,
  { enabled = true, ignoreInputs = false }: { enabled?: boolean; ignoreInputs?: boolean } = {},
) {
  const run = useEffectEvent(action);
  useEffect(() => {
    if (!enabled) return;
    function handleKey(event: KeyboardEvent) {
      const chords = typeof shortcut === "string" ? [shortcut] : shortcut;
      if (!chords.some((chord) => matchesShortcut(event, chord))) return;
      const target = event.target;
      if (target instanceof Element) {
        if (
          ignoreInputs &&
          ((target instanceof HTMLElement && target.isContentEditable) ||
            target.closest(
              'input, textarea, select, [role="textbox"], [role="searchbox"], [role="combobox"]',
            ))
        )
          return;
        if (
          target.closest(
            'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
          )
        )
          return;
      }
      // Comboboxes can keep keyboard focus on the trigger while their listbox is open.
      if (
        document.querySelector(
          '[aria-haspopup][aria-expanded="true"], [role="combobox"][aria-expanded="true"]',
        )
      )
        return;
      event.preventDefault();
      run();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [shortcut, enabled, ignoreInputs]);
}
