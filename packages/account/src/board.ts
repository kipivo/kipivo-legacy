import { z } from "zod";

const task = z.object({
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
  stage: z.enum(["todo", "active", "done"]),
});

export const personalBoard = z.strictObject({
  revision: z.int().min(0).max(2147483647),
  tasks: z
    .array(task)
    .refine(
      (tasks) => new Set(tasks.map(({ id }) => id)).size === tasks.length,
      "Task IDs must be unique.",
    ),
});

export type PersonalBoard = z.output<typeof personalBoard>;
