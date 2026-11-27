import { useSyncExternalStore } from "react";

function createPreference<T extends string>(key: string, defaultValue: T, ...choices: T[]) {
  let unsaved: T | undefined;

  function read() {
    if (unsaved !== undefined) return unsaved;
    try {
      const value = localStorage.getItem(key);
      return choices.find((choice) => choice === value) ?? defaultValue;
    } catch {
      return defaultValue;
    }
  }

  function write(value: T) {
    try {
      localStorage.setItem(key, value);
      unsaved = undefined;
    } catch {
      // Storage may be unavailable. Keep this window responsive until it closes.
      unsaved = value;
    }
    // Browser storage events are delivered only to the other windows.
    window.dispatchEvent(new Event(key));
  }

  function subscribe(onChange: () => void) {
    function sync(event: StorageEvent) {
      if (event.key !== null && event.key !== key) return;
      unsaved = undefined;
      onChange();
    }
    window.addEventListener(key, onChange);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(key, onChange);
      window.removeEventListener("storage", sync);
    };
  }

  function useValue() {
    const value = useSyncExternalStore(subscribe, read, () => defaultValue);
    return [value, write] as const;
  }

  return { read, useValue };
}

const startup = createPreference("kipivo-desktop-startup-page", "overview", "files");
const sidebar = createPreference("kipivo-desktop-sidebar", "expanded", "collapsed");

export const readStartupPage = startup.read;
export const useSidebarLayout = sidebar.useValue;

export function useWorkbenchPreferences() {
  const [startupPage, setStartupPage] = startup.useValue();
  const [sidebarLayout, setSidebarLayout] = useSidebarLayout();
  return { startupPage, setStartupPage, sidebarLayout, setSidebarLayout };
}
