import { describe, expect, it, vi } from "vitest";
import { createFileSpace } from "./files";

function createTestSpace(initialPending: string[]) {
  const pending = [...initialPending];
  const repository = {
    create: vi.fn(async () => {}),
    list: vi.fn(async () => []),
    find: vi.fn(async () => undefined),
    remove: vi.fn(async () => {}),
    listPendingDeletions: vi.fn(async (limit: number) => pending.slice(0, limit)),
    completePendingDeletion: vi.fn(async (key: string) => {
      const index = pending.indexOf(key);
      if (index !== -1) pending.splice(index, 1);
    }),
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
    files: createFileSpace(repository, storage),
  };
}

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
    expect(repository.completePendingDeletion).toHaveBeenCalledWith("files/ok");
    expect(repository.completePendingDeletion).toHaveBeenCalledWith("files/flaky");
    expect(repository.completePendingDeletion).not.toHaveBeenCalledWith("files/broken");
    expect(pending).toEqual(["files/broken"]);
  });
});
