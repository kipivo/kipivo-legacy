import { expect, it, vi } from "vitest";
import { createBoardService } from "./board";

it("compares the owner's revision without loading the board contents", async () => {
  const repository = { get: vi.fn(), save: vi.fn(), revision: vi.fn(async () => 2) };
  const board = createBoardService(repository);

  await expect(board.watch("member", "member", 2)).resolves.toEqual({
    status: "ok",
    value: { changed: false, retryAfterMs: 15_000 },
  });
  await expect(board.watch("member", "member", 1)).resolves.toEqual({
    status: "ok",
    value: { changed: true, retryAfterMs: 15_000 },
  });
  expect(repository.revision.mock.calls).toEqual([["member"], ["member"]]);
  expect(repository.get).not.toHaveBeenCalled();
  expect(repository.save).not.toHaveBeenCalled();
});

it("rejects other accounts and stops an aborted fallback before reading", async () => {
  const repository = { get: vi.fn(), save: vi.fn(), revision: vi.fn(async () => 0) };
  const board = createBoardService(repository);
  const abort = new AbortController();
  abort.abort();

  await expect(board.watch("member", "other", 0)).resolves.toEqual({ status: "forbidden" });
  await expect(board.watch("member", "member", 0, abort.signal)).rejects.toBe(abort.signal.reason);
  expect(repository.revision).not.toHaveBeenCalled();
});
