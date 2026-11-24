import type { PersonalBoard } from "@kipivo/account/board";
import { and, eq, sql } from "drizzle-orm";
import type { Database } from "./factory";
import { personalBoard } from "./schema";

const snapshot = { revision: personalBoard.revision, tasks: personalBoard.tasks };

export function createBoardRepository(db: Database) {
  return {
    async get(id: string): Promise<PersonalBoard> {
      const [board] = await db
        .select(snapshot)
        .from(personalBoard)
        .where(eq(personalBoard.userId, id));
      return board ?? { revision: 0, tasks: [] };
    },
    async revision(id: string): Promise<number> {
      const [board] = await db
        .select({ revision: personalBoard.revision })
        .from(personalBoard)
        .where(eq(personalBoard.userId, id));
      return board?.revision ?? 0;
    },
    async save(id: string, { revision, tasks }: PersonalBoard): Promise<PersonalBoard | undefined> {
      if (revision === 0) {
        const [board] = await db
          .insert(personalBoard)
          .values({ userId: id, revision: 1, tasks })
          .onConflictDoNothing({ target: personalBoard.userId })
          .returning(snapshot);
        return board;
      }
      const [board] = await db
        .update(personalBoard)
        .set({ revision: sql`${personalBoard.revision} + 1`, tasks })
        .where(and(eq(personalBoard.userId, id), eq(personalBoard.revision, revision)))
        .returning(snapshot);
      return board;
    },
  };
}
