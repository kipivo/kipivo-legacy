import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import { WorkspaceLoading } from "@/routes/(app)/-layout/loading";

export function BoardLoading({ locale = "en" }: { locale?: Locale }) {
  return <WorkspaceLoading variant="board" label={m.workbenchOpening({}, { locale })} />;
}
