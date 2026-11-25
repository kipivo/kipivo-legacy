import { useTheme } from "@kipivo/ui/components/theme-provider";
import { isMyGo } from "mygo-runtime";
import { useEffect, useLayoutEffect } from "react";
import { Window } from "../../mygo";
import { useLocale } from "./locale";

export function WindowPreferences() {
  const locale = useLocale();
  const { theme } = useTheme();

  useLayoutEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (theme === undefined || !isMyGo()) return;
    void Window.setTheme(theme).catch(() => {
      // The WebView theme still works when native window theming is unavailable.
    });
  }, [theme]);

  return null;
}
