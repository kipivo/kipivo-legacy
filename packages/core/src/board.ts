import type { PersonalBoard } from "@kipivo/account/board";

interface BoardRepository {
  get(id: string): Promise<PersonalBoard>;
  save(id: string, board: PersonalBoard): Promise<PersonalBoard | undefined>;
}

type BoardResult = { status: "ok"; value: PersonalBoard } | { status: "forbidden" };

export function createBoardService(boards: BoardRepository) {
  return {
    async get(actorId: string, id: string): Promise<BoardResult> {
      if (actorId !== id) return { status: "forbidden" };
      return { status: "ok", value: await boards.get(id) };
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
