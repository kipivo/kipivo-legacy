import { languageNames } from "@kipivo/i18n/languages";
import { m } from "@kipivo/i18n/messages";
import { locales, type Locale } from "@kipivo/i18n/runtime";
import {
  DashboardIcon,
  KeyboardIcon,
  SlidersHorizontalIcon,
  UserIcon,
  type IconComponent,
} from "@kipivo/ui/icons";
import { formatForDisplay } from "@tanstack/hotkeys";
import { bindings } from "./bindings";

export const shortcutGroups = [
  {
    windowLabel: m.workbenchTitle,
    actions: [{ id: "openSettings", label: m.desktopShortcutOpenSettings }],
  },
  {
    windowLabel: m.desktopPersonalSettings,
    actions: [
      { id: "searchSettings", label: m.desktopSettingsSearch },
      { id: "clearSearch", label: m.desktopSettingsClearSearch },
      { id: "closeSettings", label: m.desktopShortcutCloseSettings },
    ],
  },
] as const;

const sections = [
  {
    id: "account",
    label: m.desktopAuthAccount,
    icon: UserIcon,
    items: [
      {
        id: "name",
        terms: [
          m.desktopSettingsProfile,
          m.desktopSettingsAccount,
          m.desktopDisplayName,
          m.credentialName,
        ],
      },
      {
        id: "email",
        terms: [m.desktopSettingsProfile, m.desktopSettingsAccount, m.credentialEmail],
      },
    ],
  },
  {
    id: "preferences",
    label: m.desktopSettingsPreferences,
    icon: SlidersHorizontalIcon,
    items: [
      {
        id: "menu",
        terms: [
          m.desktopSettingsMenuLabel,
          m.desktopMenuLabelHint,
          m.desktopSettingsAccount,
          m.credentialName,
          m.credentialEmail,
        ],
      },
      {
        id: "theme",
        terms: [
          m.themeLabel,
          m.desktopColorMode,
          m.desktopColorModeHint,
          m.desktopSettingsDevice,
          m.homeAppearance,
          m.themeSystem,
          m.themeLight,
          m.themeDark,
        ],
      },
      { id: "language", terms: [m.languageLabel, m.desktopLanguageHint, m.desktopSettingsDevice] },
    ],
  },
  {
    id: "workbench",
    label: m.workbenchTitle,
    icon: DashboardIcon,
    items: [
      {
        id: "startupPage",
        terms: [
          m.desktopSettingsStartupPage,
          m.desktopSettingsStartupPageHint,
          m.desktopSettingsDevice,
          m.workbenchBoard,
          m.desktopFilesTitle,
        ],
      },
      {
        id: "sidebarLayout",
        terms: [
          m.desktopSettingsSidebarLayout,
          m.desktopSettingsSidebarLayoutHint,
          m.desktopSettingsDevice,
          m.desktopSettingsSidebarExpanded,
          m.desktopSettingsSidebarCollapsed,
        ],
      },
    ],
  },
  {
    id: "shortcuts",
    label: m.desktopSettingsShortcuts,
    icon: KeyboardIcon,
    items: shortcutGroups.flatMap(({ windowLabel, actions }) =>
      actions.map(({ id, label }) => ({
        id,
        terms: [windowLabel, label],
        aliases: [
          bindings[id],
          formatForDisplay(bindings[id], { platform: "mac", separatorToken: "" }),
          formatForDisplay(bindings[id], { platform: "windows" }),
          ...["Cmd+", "Command+", "Control+"].map((modifier) =>
            bindings[id].replace("Mod+", modifier),
          ),
        ],
      })),
    ),
  },
] as const;

export type SettingsSection = (typeof sections)[number]["id"];
export type SettingItem = (typeof sections)[number]["items"][number]["id"];

function normalize(text: string) {
  return text.normalize("NFKC").trim().toLowerCase();
}

// Searching across supported languages keeps the language setting visible when the user switches.
const indexedSections = sections.map(({ id, label, icon, items }) => ({
  id,
  label,
  icon,
  items: items.map((item) => {
    const labels: string[] = locales.flatMap((locale) =>
      [label, ...item.terms].map((message) => message({}, { locale })),
    );
    if (item.id === "language") labels.push(...Object.values(languageNames), ...locales);
    if ("aliases" in item) labels.push(...item.aliases);
    return { id: item.id, keywords: normalize(labels.join(" ")) };
  }),
}));

export function getSettingsMenu(
  locale: Locale,
  query: string,
): { id: SettingsSection; label: string; icon: IconComponent; items: readonly SettingItem[] }[] {
  const words = normalize(query).split(/\s+/);
  return indexedSections.flatMap(({ id, label, icon, items }) => {
    const matches = items.filter(({ keywords }) => words.every((word) => keywords.includes(word)));
    return matches.length
      ? [{ id, label: label({}, { locale }), icon, items: matches.map((item) => item.id) }]
      : [];
  });
}
