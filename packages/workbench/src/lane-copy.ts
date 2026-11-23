import { m } from "@kipivo/i18n/messages";
import type { Locale } from "@kipivo/i18n/runtime";
import type { Stage } from "./tasks";

type LaneMessage = (inputs: Record<string, never>, options: { locale: Locale }) => string;

export const laneCopy = {
  todo: { label: m.workbenchTodo, empty: m.workbenchTodoEmpty },
  active: { label: m.workbenchActive, empty: m.workbenchActiveEmpty },
  done: { label: m.workbenchDone, empty: m.workbenchDoneEmpty },
} satisfies Record<Stage, { label: LaneMessage; empty: LaneMessage }>;
