import { z } from "zod";

export const boardTaskStage = z.enum(["todo", "active", "done"]);

export const boardTask = z.object({
  id: z
    .string()
    .min(1)
    .max(128)
    .refine((value) => !value.includes("\u0000")),
  title: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .refine((value) => !value.includes("\u0000")),
  note: z
    .string()
    .max(2000)
    .refine((value) => !value.includes("\u0000")),
  stage: boardTaskStage,
});

export type BoardTask = z.output<typeof boardTask>;
export type BoardTaskStage = z.output<typeof boardTaskStage>;

function taskList<Schema extends z.ZodType<BoardTask>>(schema: Schema) {
  return z
    .array(schema)
    .refine(
      (tasks) => new Set(tasks.map(({ id }) => id)).size === tasks.length,
      "Task IDs must be unique.",
    );
}

export const boardTasks = taskList(boardTask);
// The browser retains metadata from older local records when validating known fields.
export const storedBoardTasks = taskList(boardTask.loose());

export const boardRevision = z.int().min(0).max(2147483647);
export const personalBoard = z.strictObject({ revision: boardRevision, tasks: boardTasks });
export const boardChange = z.strictObject({
  changed: z.boolean(),
  retryAfterMs: z.int().nonnegative(),
});

export type PersonalBoard = z.output<typeof personalBoard>;
export type BoardChange = z.output<typeof boardChange>;
