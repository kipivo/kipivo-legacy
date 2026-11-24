import { m } from "@kipivo/i18n/messages";

export const homeSections = [
  { id: "example", label: m.homeExampleRun },
  { id: "quickstart", label: m.homeQuickstart },
  { id: "workspace-guide", label: m.homeGuide },
] as const;

export type HomeSectionId = (typeof homeSections)[number]["id"];
