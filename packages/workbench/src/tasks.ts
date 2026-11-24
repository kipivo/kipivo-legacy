import { boardTaskStage, type BoardTask, type BoardTaskStage } from "@kipivo/account/board";

const laneMarkers: Record<BoardTaskStage, string> = {
  todo: "border-[1.5px] border-dashed border-muted-foreground",
  active:
    "border-[1.5px] border-primary bg-[linear-gradient(90deg,var(--primary)_50%,transparent_50%)]",
  done: "bg-workspace-success after:absolute after:top-[3px] after:left-[3px] after:h-1 after:w-[7px] after:-rotate-45 after:border-b-[1.5px] after:border-l-[1.5px] after:border-card",
};

export const lanes = boardTaskStage.options.map((id) => ({ id, marker: laneMarkers[id] }));
export type Stage = BoardTaskStage;
export type Task = BoardTask;
// Returning undefined skips the write and keeps the current tasks.
export type UpdateTasks = (current: Task[]) => Task[] | undefined;

export function getDraftIssue(task: Task | undefined, tasks: Task[]) {
  if (!task) return;
  const latest = tasks.find(({ id }) => id === task.id);
  if (!latest) return "removed";
  if (latest.title !== task.title || latest.note !== task.note || latest.stage !== task.stage) {
    return "changed";
  }
}
