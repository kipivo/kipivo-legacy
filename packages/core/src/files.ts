import {
  defaultFileQuotaBytes,
  fileStorageKey,
  type FileList,
  type PersonalFile,
} from "@kipivo/account/files";

type FileRecord = Omit<PersonalFile, "createdAt"> & { createdAt: Date };

interface FileRepository {
  reserveUpload(
    userId: string,
    id: string,
    bytes: number,
    limitBytes: number,
  ): Promise<"reserved" | "quota" | "unavailable">;
  completeUpload(file: FileRecord & { userId: string }): Promise<boolean>;
  releaseUpload(userId: string, id: string): Promise<void>;
  list(
    userId: string,
    limit: number,
  ): Promise<{
    files: FileRecord[];
    usage: Pick<FileList["quota"], "usedBytes" | "reservedBytes">;
  }>;
  find(userId: string, id: string): Promise<FileRecord | undefined>;
  remove(userId: string, id: string): Promise<boolean>;
  claimPendingDeletions(limit: number, token: string): Promise<{ key: string }[]>;
  completePendingDeletion(key: string, token: string): Promise<boolean>;
  retryPendingDeletion(key: string, token: string): Promise<boolean>;
}

interface FileStorage {
  write(key: string, data: Uint8Array, options: { signal: AbortSignal }): Promise<void>;
  readStream(
    key: string,
    options: { signal: AbortSignal },
  ): Promise<{ body: ReadableStream<Uint8Array> } | null>;
  delete(key: string, options?: { signal?: AbortSignal }): Promise<void>;
}

type DrainPendingDeletionsOptions = {
  onResult?: (outcome: "succeeded" | "retry") => void;
  signal?: AbortSignal;
  batchSize?: number;
  concurrency?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
};

const listLimit = 100;
const defaultDrainBatchSize = 100;
const defaultDrainConcurrency = 4;
const defaultMaxAttempts = 3;
const defaultRetryDelayMs = 100;

function serialize({ createdAt, ...file }: FileRecord): PersonalFile {
  return { ...file, createdAt: createdAt.toISOString() };
}

function sleep(ms: number) {
  return ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

async function deleteWithRetry(
  storage: FileStorage,
  key: string,
  maxAttempts: number,
  retryDelayMs: number,
  signal?: AbortSignal,
) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await storage.delete(key, signal ? { signal } : undefined);
      return true;
    } catch {
      if (signal?.aborted) return false;
      if (attempt < maxAttempts) await sleep(retryDelayMs * 2 ** (attempt - 1));
    }
  }
  return false;
}

export class FileStorageError extends Error {
  constructor(cause?: unknown) {
    super("File storage is unavailable.", { cause });
    this.name = "FileStorageError";
  }
}

export class FileQuotaExceededError extends Error {
  constructor() {
    super("Your file space is full. Delete a file or wait for uploads to finish, then try again.");
    this.name = "FileQuotaExceededError";
  }
}

export function createFileSpace(
  repository: FileRepository,
  storage: FileStorage,
  quotaBytes = defaultFileQuotaBytes,
  onDeleteQueued?: () => void,
) {
  return {
    async list(userId: string): Promise<FileList> {
      const { files, usage } = await repository.list(userId, listLimit);
      return { items: files.map(serialize), quota: { ...usage, limitBytes: quotaBytes } };
    },
    async upload(userId: string, name: string, data: Uint8Array, signal: AbortSignal) {
      const file: FileRecord = {
        id: crypto.randomUUID(),
        name,
        size: data.byteLength,
        createdAt: new Date(),
      };
      signal.throwIfAborted();
      const reserved = await repository.reserveUpload(userId, file.id, file.size, quotaBytes);
      if (reserved === "quota") throw new FileQuotaExceededError();
      if (reserved !== "reserved") throw new FileStorageError();
      try {
        await storage.write(fileStorageKey(file.id), data, { signal }).catch((cause) => {
          throw new FileStorageError(cause);
        });
        if (!(await repository.completeUpload({ ...file, userId }))) throw new FileStorageError();
      } catch (cause) {
        // The reservation tracks cleanup. Release the quota without deleting a possibly committed file.
        await repository.releaseUpload(userId, file.id).catch(() => {});
        throw cause;
      }
      return serialize(file);
    },
    async download(userId: string, id: string, signal: AbortSignal) {
      const file = await repository.find(userId, id);
      if (!file) return;
      const object = await storage
        .readStream(fileStorageKey(file.id), { signal })
        .catch((cause) => {
          throw new FileStorageError(cause);
        });
      if (object) return { name: file.name, size: file.size, body: object.body };
    },
    async remove(userId: string, id: string) {
      const removed = await repository.remove(userId, id);
      if (removed) onDeleteQueued?.();
      return removed;
    },
    async drainPendingDeletions(options?: DrainPendingDeletionsOptions) {
      const batchSize = Math.max(1, options?.batchSize ?? defaultDrainBatchSize);
      const concurrency = Math.max(1, options?.concurrency ?? defaultDrainConcurrency);
      const maxAttempts = Math.max(1, options?.maxAttempts ?? defaultMaxAttempts);
      const retryDelayMs = Math.max(0, options?.retryDelayMs ?? defaultRetryDelayMs);

      let claimed = 0;
      let deleted = 0;
      let failed = 0;
      while (claimed < defaultDrainBatchSize && !options?.signal?.aborted) {
        const token = crypto.randomUUID();
        const count = Math.min(batchSize, concurrency, defaultDrainBatchSize - claimed);
        const rows = await repository.claimPendingDeletions(count, token);
        if (!rows.length) break;
        claimed += rows.length;
        const results = await Promise.allSettled(
          rows.map(async ({ key }) => {
            const ok = await deleteWithRetry(
              storage,
              key,
              maxAttempts,
              retryDelayMs,
              options?.signal,
            );
            if (ok) {
              if (await repository.completePendingDeletion(key, token)) {
                deleted++;
                options?.onResult?.("succeeded");
              }
            } else if (await repository.retryPendingDeletion(key, token)) {
              failed++;
              options?.onResult?.("retry");
            }
          }),
        );
        for (const result of results) {
          if (result.status === "rejected") throw result.reason;
        }
      }
      return { deleted, failed };
    },
  };
}

export type FileSpace = ReturnType<typeof createFileSpace>;
