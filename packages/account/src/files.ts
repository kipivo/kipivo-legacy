import { z } from "zod";

export const maxFileBytes = 25 * 1024 * 1024;
export const defaultFileQuotaBytes = 1024 * 1024 * 1024;
export const fileStorageKey = (id: string) => `files/${id}`;
export const fileId = z.uuid();
export const fileName = z
  .string()
  .min(1)
  .max(255)
  .refine((name) => {
    return name.trim() !== "" && name !== "." && name !== ".." && !/[\\/\p{Cc}\p{Cs}]/u.test(name);
  });

export const personalFile = z.object({
  id: fileId,
  name: fileName,
  size: z.number().int().min(0).max(maxFileBytes),
  createdAt: z.iso.datetime(),
});

export const fileList = z.object({
  items: z.array(personalFile),
  quota: z.object({
    usedBytes: z.int().min(0),
    reservedBytes: z.int().min(0),
    limitBytes: z.int().positive(),
  }),
});

export type PersonalFile = z.infer<typeof personalFile>;
export type FileList = z.infer<typeof fileList>;
