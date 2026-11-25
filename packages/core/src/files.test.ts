import { describe, expect, it, vi } from "vitest";
import { createFileSpace, FileQuotaExceededError, FileStorageError } from "./files";

type Repository = Parameters<typeof createFileSpace>[0];

function createTestSpace(initialPending: string[] = [], quotaBytes?: number) {
  const pending = [...initialPending];
  const leases = new Map<string, string>();
  const repository = {
    reserveUpload: vi.fn<Repository["reserveUpload"]>(async () => "reserved"),
    completeUpload: vi.fn<Repository["completeUpload"]>(async () => true),
    releaseUpload: vi.fn<Repository["releaseUpload"]>(async () => {}),
    list: vi.fn<Repository["list"]>(async () => ({
      files: [],
      usage: { usedBytes: 0, reservedBytes: 0 },
    })),
    find: vi.fn(async () => undefined),
    remove: vi.fn(async () => true),
    claimPendingDeletions: vi.fn(async (limit: number, token: string) => {
      const keys = pending.filter((key) => !leases.has(key)).slice(0, limit);
      for (const key of keys) leases.set(key, token);
      return keys.map((key) => ({ key }));
    }),
    completePendingDeletion: vi.fn(async (key: string, token: string) => {
      if (leases.get(key) !== token) return false;
      pending.splice(pending.indexOf(key), 1);
      return true;
    }),
    retryPendingDeletion: vi.fn(async (key: string, token: string) => leases.get(key) === token),
  };
  const storage = {
    write: vi.fn(async () => {}),
    readStream: vi.fn(async () => null),
    delete: vi.fn(async (_key: string) => {}),
  };
  return {
    pending,
    repository,
    storage,
    files: createFileSpace(repository, storage, quotaBytes),
  };
}

describe("file upload quota", () => {
  const signal = new AbortController().signal;
  const data = new Uint8Array([1, 2, 3, 4]);

  it("rejects excess usage before contacting object storage", async () => {
    const { files, repository, storage } = createTestSpace([], 8);
    repository.reserveUpload.mockResolvedValueOnce("quota");
    await expect(files.upload("owner", "file.bin", data, signal)).rejects.toThrow(
      FileQuotaExceededError,
    );
    expect(repository.reserveUpload).toHaveBeenCalledWith("owner", expect.any(String), 4, 8);
    expect(storage.write).not.toHaveBeenCalled();
  });

  it("frees a failed upload's reservation so another upload can use the space", async () => {
    const { files, repository, storage } = createTestSpace([], 4);
    let held = false;
    repository.reserveUpload.mockImplementation(async () => {
      if (held) return "quota";
      held = true;
      return "reserved";
    });
    repository.releaseUpload.mockImplementation(async () => {
      held = false;
    });
    storage.write.mockRejectedValueOnce(new Error("S3 is unreachable"));
    await expect(files.upload("owner", "file.bin", data, signal)).rejects.toThrow(FileStorageError);
    expect(repository.releaseUpload).toHaveBeenCalledWith("owner", expect.any(String));
    expect(repository.completeUpload).not.toHaveBeenCalled();
    await expect(files.upload("owner", "retry.bin", data, signal)).resolves.toMatchObject({
      name: "retry.bin",
      size: 4,
    });
  });

  it("leaves uncertain commits for the repository to reconcile", async () => {
    const { files, repository, storage } = createTestSpace();
    repository.completeUpload.mockRejectedValueOnce(new Error("Connection lost during commit"));
    await expect(files.upload("owner", "file.bin", data, signal)).rejects.toThrow(
      "Connection lost",
    );
    expect(repository.releaseUpload).toHaveBeenCalledWith("owner", expect.any(String));
    expect(storage.delete).not.toHaveBeenCalled();
  });
});

describe("createFileSpace.drainPendingDeletions", () => {
  it("drains multiple batches with bounded concurrency", async () => {
    const keys = Array.from({ length: 7 }, (_, i) => `files/file-${i}`);
    const { pending, storage, files } = createTestSpace(keys);

    let inFlight = 0;
    let maxInFlight = 0;
    storage.delete.mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight--;
    });

    const result = await files.drainPendingDeletions({
      batchSize: 3,
      concurrency: 2,
      maxAttempts: 2,
      retryDelayMs: 0,
    });

    expect(result).toEqual({ deleted: 7, failed: 0 });
    expect(maxInFlight).toBeLessThanOrEqual(2);
    expect(pending).toEqual([]);
  });

  it("retries transient delete errors and leaves persistent failures pending", async () => {
    const { pending, repository, storage, files } = createTestSpace([
      "files/ok",
      "files/flaky",
      "files/broken",
    ]);

    const attempts = new Map<string, number>();
    storage.delete.mockImplementation(async (key: string) => {
      const count = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, count);
      if (key === "files/flaky" && count < 2) throw new Error("transient S3 error");
      if (key === "files/broken") throw new Error("persistent S3 outage");
    });

    const result = await files.drainPendingDeletions({
      batchSize: 10,
      concurrency: 2,
      maxAttempts: 3,
      retryDelayMs: 0,
    });

    expect(result).toEqual({ deleted: 2, failed: 1 });
    expect(attempts.get("files/ok")).toBe(1);
    expect(attempts.get("files/flaky")).toBe(2);
    expect(attempts.get("files/broken")).toBe(3);
    expect(repository.completePendingDeletion).toHaveBeenCalledWith("files/ok", expect.any(String));
    expect(repository.completePendingDeletion).toHaveBeenCalledWith(
      "files/flaky",
      expect.any(String),
    );
    expect(repository.completePendingDeletion).not.toHaveBeenCalledWith(
      "files/broken",
      expect.any(String),
    );
    expect(pending).toEqual(["files/broken"]);
  });
});
