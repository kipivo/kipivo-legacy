import type { PersonalBoard } from "@kipivo/account/board";
import { canAccessOrgBoard } from "@kipivo/rbac/org";
import { and, eq, lt, sql } from "drizzle-orm";
import type { Database } from "./factory";
import { member, organization, orgBoard } from "./schema";

const snapshot = { revision: orgBoard.revision, tasks: orgBoard.tasks };
const emptyBoard: PersonalBoard = { revision: 0, tasks: [] };
const membership = (userId: string, orgId: string) =>
  and(eq(member.userId, userId), eq(member.organizationId, orgId));

export function createOrgBoardRepository(db: Database) {
  return {
    async get(actorId: string, orgId: string) {
      const [row] = await db
        .select({ role: member.role, board: snapshot })
        .from(member)
        .leftJoin(orgBoard, eq(orgBoard.orgId, member.organizationId))
        .where(membership(actorId, orgId));
      if (!row) return { status: "not_found" } as const;
      if (!canAccessOrgBoard(row.role, "read")) return { status: "forbidden" } as const;
      return { status: "ok", value: row.board ?? emptyBoard } as const;
    },
    async revision(actorId: string, orgId: string) {
      const [row] = await db
        .select({ role: member.role, revision: orgBoard.revision })
        .from(member)
        .leftJoin(orgBoard, eq(orgBoard.orgId, member.organizationId))
        .where(membership(actorId, orgId));
      if (!row) return { status: "not_found" } as const;
      if (!canAccessOrgBoard(row.role, "read")) return { status: "forbidden" } as const;
      return { status: "ok", value: row.revision ?? 0 } as const;
    },
    save(actorId: string, orgId: string, { tasks, revision }: PersonalBoard) {
      return db.transaction(async (tx) => {
        // Take the organization lock before the membership lock, matching cascading deletion.
        const [org] = await tx
          .select({ id: organization.id })
          .from(organization)
          .where(eq(organization.id, orgId))
          .for("key share");
        if (!org) return { status: "not_found" } as const;
        const [membershipRow] = await tx
          .select({ role: member.role })
          .from(member)
          .where(membership(actorId, orgId))
          .for("share");
        if (!membershipRow) return { status: "not_found" } as const;
        if (!canAccessOrgBoard(membershipRow.role, "write"))
          return { status: "forbidden" } as const;

        const [value] =
          revision === 0
            ? await tx
                .insert(orgBoard)
                .values({ orgId, revision: 1, tasks })
                .onConflictDoNothing({ target: orgBoard.orgId })
                .returning(snapshot)
            : await tx
                .update(orgBoard)
                .set({ revision: sql`${orgBoard.revision} + 1`, tasks })
                .where(
                  and(
                    eq(orgBoard.orgId, orgId),
                    eq(orgBoard.revision, revision),
                    lt(orgBoard.revision, 2147483647),
                  ),
                )
                .returning(snapshot);
        return value ? ({ status: "ok", value } as const) : ({ status: "conflict" } as const);
      });
    },
  };
}
