export const lanes = [
  {
    id: "todo",
    marker: "border-[1.5px] border-dashed border-muted-foreground",
  },
  {
    id: "active",
    marker:
      "border-[1.5px] border-primary bg-[linear-gradient(90deg,var(--primary)_50%,transparent_50%)]",
  },
  {
    id: "done",
    marker:
      "bg-workspace-success after:absolute after:top-[3px] after:left-[3px] after:h-1 after:w-[7px] after:-rotate-45 after:border-b-[1.5px] after:border-l-[1.5px] after:border-card",
  },
] as const;
export type Stage = (typeof lanes)[number]["id"];
export type Task = { id: string; title: string; note: string; stage: Stage };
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

export function readTasks(value: string | null): Task[] {
  if (!value) return [];
  const data: unknown = JSON.parse(value);
  if (
    !Array.isArray(data) ||
    !data.every(
      (t) =>
        t &&
        typeof t.id === "string" &&
        typeof t.title === "string" &&
        typeof t.note === "string" &&
        lanes.some((lane) => lane.id === t.stage),
    )
  )
    throw new Error("Invalid board");
  return data;
}
