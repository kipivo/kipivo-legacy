import { fileStorageKey, type FileList, type PersonalFile } from "@kipivo/account/files";

type FileRecord = Omit<PersonalFile, "createdAt"> & { createdAt: Date };

interface FileRepository {
  create(file: FileRecord & { userId: string }): Promise<void>;
  list(userId: string, limit: number): Promise<FileRecord[]>;
  find(userId: string, id: string): Promise<FileRecord | undefined>;
  remove(userId: string, id: string): Promise<void>;
  listPendingDeletions(limit: number): Promise<string[]>;
  completePendingDeletion(storageKey: string): Promise<void>;
}

interface FileStorage {
  write(key: string, data: Uint8Array, options: { signal: AbortSignal }): Promise<void>;
  readStream(
    key: string,
    options: { signal: AbortSignal },
  ): Promise<{ body: ReadableStream<Uint8Array> } | null>;
  delete(key: string): Promise<void>;
}

type DrainPendingDeletionsOptions = {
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
) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await storage.delete(key);
      return true;
    } catch {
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

export function createFileSpace(repository: FileRepository, storage: FileStorage) {
  return {
    async list(userId: string): Promise<FileList> {
      const files = await repository.list(userId, listLimit);
      return { items: files.map(serialize) };
    },
    async upload(userId: string, name: string, data: Uint8Array, signal: AbortSignal) {
      const file: FileRecord = {
        id: crypto.randomUUID(),
        name,
        size: data.byteLength,
        createdAt: new Date(),
      };
      const key = fileStorageKey(file.id);
      await storage.write(key, data, { signal }).catch((cause) => {
        throw new FileStorageError(cause);
      });
      try {
        await repository.create({ ...file, userId });
      } catch (cause) {
        await storage.delete(key).catch(() => {});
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
      const file = await repository.find(userId, id);
      if (!file) return false;
      await storage.delete(fileStorageKey(file.id)).catch((cause) => {
        throw new FileStorageError(cause);
      });
      await repository.remove(userId, file.id);
      return true;
    },
    async drainPendingDeletions(options?: DrainPendingDeletionsOptions) {
      const batchSize = Math.max(1, options?.batchSize ?? defaultDrainBatchSize);
      const concurrency = Math.max(1, options?.concurrency ?? defaultDrainConcurrency);
      const maxAttempts = Math.max(1, options?.maxAttempts ?? defaultMaxAttempts);
      const retryDelayMs = Math.max(0, options?.retryDelayMs ?? defaultRetryDelayMs);

      const attempted = new Set<string>();
      let deleted = 0;
      let failed = 0;

      while (true) {
        const keys = (await repository.listPendingDeletions(batchSize)).filter(
          (key) => !attempted.has(key),
        );
        if (!keys.length) break;

        let cursor = 0;
        const workerCount = Math.min(concurrency, keys.length);
        await Promise.all(
          Array.from({ length: workerCount }, async () => {
            while (cursor < keys.length) {
              const key = keys[cursor++];
              if (!key) break;
              attempted.add(key);
              const ok = await deleteWithRetry(storage, key, maxAttempts, retryDelayMs);
              if (ok) {
                await repository.completePendingDeletion(key);
                deleted++;
              } else {
                failed++;
              }
            }
          }),
        );
      }

      return { deleted, failed };
    },
  };
}

export type FileSpace = ReturnType<typeof createFileSpace>;
