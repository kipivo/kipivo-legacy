import { and, desc, eq } from "drizzle-orm";
import type { Database } from "./factory";
import { personalFile } from "./schema";

const { id, name, size, createdAt, userId } = personalFile;
const fields = { id, name, size, createdAt };

export function createFileRepository(db: Database) {
  const owns = (owner: string, file: string) => and(eq(userId, owner), eq(id, file));
  return {
    async create(file: typeof personalFile.$inferInsert) {
      await db.insert(personalFile).values(file);
    },
    list(owner: string, limit: number) {
      return db
        .select(fields)
        .from(personalFile)
        .where(eq(userId, owner))
        .orderBy(desc(createdAt), desc(id))
        .limit(limit);
    },
    async find(owner: string, file: string) {
      const [record] = await db.select(fields).from(personalFile).where(owns(owner, file));
      return record;
    },
    async remove(owner: string, file: string) {
      await db.delete(personalFile).where(owns(owner, file));
    },
  };
}
