import { useTheme } from "@kipivo/ui/components/theme-provider";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useLayoutEffect } from "react";
import { useLocale } from "./locale";

export function WindowPreferences() {
  const locale = useLocale();
  const { theme } = useTheme();

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useLayoutEffect(() => {
    if (isTauri() && /Mac/i.test(navigator.userAgent)) {
      document.documentElement.dataset.desktopTitlebar = "overlay";
    } else {
      delete document.documentElement.dataset.desktopTitlebar;
    }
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
