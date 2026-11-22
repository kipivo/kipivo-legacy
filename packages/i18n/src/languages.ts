import type { Locale } from "@kipivo/i18n/runtime";

/** Each language's own name, for selectors that list every locale. */
export const languageNames = {
  en: "English",
  "zh-CN": "简体中文",
} satisfies Record<Locale, string>;
