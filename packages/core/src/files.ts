import type { FileList, PersonalFile } from "@kipivo/account/files";

type FileRecord = Omit<PersonalFile, "createdAt"> & { createdAt: Date };

interface FileRepository {
  create(file: FileRecord & { userId: string }): Promise<void>;
  list(userId: string, limit: number): Promise<FileRecord[]>;
  find(userId: string, id: string): Promise<FileRecord | undefined>;
  remove(userId: string, id: string): Promise<void>;
}

interface FileStorage {
  write(key: string, data: Uint8Array, options: { signal: AbortSignal }): Promise<void>;
  readStream(
    key: string,
    options: { signal: AbortSignal },
  ): Promise<{ body: ReadableStream<Uint8Array> } | null>;
  delete(key: string): Promise<void>;
}

const listLimit = 100;
const storageKey = (id: string) => `files/${id}`;

function serialize({ createdAt, ...file }: FileRecord): PersonalFile {
  return { ...file, createdAt: createdAt.toISOString() };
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
      const key = storageKey(file.id);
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
      const object = await storage.readStream(storageKey(file.id), { signal }).catch((cause) => {
        throw new FileStorageError(cause);
      });
      if (object) return { name: file.name, size: file.size, body: object.body };
    },
    async remove(userId: string, id: string) {
      const file = await repository.find(userId, id);
      if (!file) return false;
      await storage.delete(storageKey(file.id)).catch((cause) => {
        throw new FileStorageError(cause);
      });
      await repository.remove(userId, file.id);
      return true;
    },
  };
}

export type FileSpace = ReturnType<typeof createFileSpace>;
