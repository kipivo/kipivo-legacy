import type { BoardChange, PersonalBoard } from "@kipivo/account/board";

interface BoardRepository {
  get(id: string): Promise<PersonalBoard>;
  revision(id: string): Promise<number>;
  save(id: string, board: PersonalBoard): Promise<PersonalBoard | undefined>;
}

type BoardDenial = "forbidden" | "not_found";
export type BoardAccessResult<Value, Denied extends BoardDenial> =
  | { status: "ok"; value: Value }
  | { status: Denied };

export type BoardRevisionWatcher = <Denied extends BoardDenial>(
  id: string,
  readRevision: () => Promise<BoardAccessResult<number, Denied>>,
  revision: number,
  signal?: AbortSignal,
) => Promise<BoardAccessResult<BoardChange, Denied>>;

export const checkBoardRevision: BoardRevisionWatcher = async (
  _id,
  readRevision,
  revision,
  signal,
) => {
  signal?.throwIfAborted();
  const result = await readRevision();
  signal?.throwIfAborted();
  return "value" in result
    ? { status: "ok", value: { changed: result.value !== revision, retryAfterMs: 15_000 } }
    : result;
};

type BoardResult<Value = PersonalBoard> = BoardAccessResult<Value, "forbidden">;

export function createBoardService(
  boards: BoardRepository,
  watchBoardRevision: BoardRevisionWatcher = checkBoardRevision,
) {
  return {
    async get(actorId: string, id: string): Promise<BoardResult> {
      if (actorId !== id) return { status: "forbidden" };
      return { status: "ok", value: await boards.get(id) };
    },
    async watch(
      actorId: string,
      id: string,
      revision: number,
      signal?: AbortSignal,
    ): Promise<BoardResult<BoardChange>> {
      if (actorId !== id) return { status: "forbidden" };
      return watchBoardRevision<"forbidden">(
        id,
        async () => ({ status: "ok", value: await boards.revision(id) }),
        revision,
        signal,
      );
    },
    async save(
      actorId: string,
      id: string,
      board: PersonalBoard,
    ): Promise<BoardResult | { status: "conflict" }> {
      if (actorId !== id) return { status: "forbidden" };
      const saved = await boards.save(id, board);
      if (!saved) return { status: "conflict" };
      return { status: "ok", value: saved };
    },
  };
}

export type BoardService = ReturnType<typeof createBoardService>;

export type OrgBoardResult<Value = PersonalBoard> = BoardAccessResult<Value, BoardDenial>;

export interface OrgBoardAccess {
  get(actorId: string, orgId: string): Promise<OrgBoardResult>;
  watch(
    actorId: string,
    orgId: string,
    revision: number,
    signal?: AbortSignal,
  ): Promise<OrgBoardResult<BoardChange>>;
  save(
    actorId: string,
    orgId: string,
    snapshot: PersonalBoard,
  ): Promise<OrgBoardResult | { status: "conflict" }>;
}
