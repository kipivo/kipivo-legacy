import { useTheme } from "@kipivo/ui/components/theme-provider";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useLayoutEffect } from "react";
import { useLocale, useSyncWindowLocale } from "./locale";

export function isMacDesktop() {
  return isTauri() && typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);
}

export function WindowPreferences() {
  const { locale, setLocale } = useLocale();
  useSyncWindowLocale(setLocale);
  const { theme } = useTheme();

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useLayoutEffect(() => {
    if (!isMacDesktop()) return;
    const { dataset } = document.documentElement;
    dataset.desktopTitlebar = "overlay";
    const appWindow = getCurrentWindow();
    let active = true;
    let revision = 0;
    let stopListening: (() => void) | undefined;

    async function syncFullscreen() {
      if (!active) return;
      const request = ++revision;
      try {
        const fullscreen = await appWindow.isFullscreen();
        if (active && request === revision) {
          if (fullscreen) dataset.desktopFullscreen = "true";
          else delete dataset.desktopFullscreen;
        }
      } catch {
        // Keep the last known inset when the native window is unavailable.
      }
    }

    // AppKit's completed fullscreen transitions arrive as native resize events.
    void appWindow.onResized(syncFullscreen).then((unlisten) => {
      if (!active) return unlisten();
      stopListening = unlisten;
      void syncFullscreen();
    }, syncFullscreen);

    return () => {
      active = false;
      stopListening?.();
      delete dataset.desktopTitlebar;
      delete dataset.desktopFullscreen;
    };
  }, []);

  useEffect(() => {
    if (theme === undefined || !isTauri()) return;
    void getCurrentWindow()
      .setTheme(theme === "system" ? null : theme)
      .catch(() => {
        // The WebView theme still works when native window theming is unavailable.
      });
  }, [theme]);

  return null;
}
