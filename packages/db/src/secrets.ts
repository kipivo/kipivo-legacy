import { and, asc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import type { Database } from "./factory";
import { secretEntry } from "./schema";

export type SecretScope = "instance" | "org" | "user";

export interface SecretMetadata {
  id: string;
  scope: SecretScope;
  ownerId: string;
  name: string;
  keyVersion: string;
  suffix: string;
  createdAt: Date;
  updatedAt: Date;
  lastUsedAt: Date | null;
}

export function createSecretRepository(db: Database) {
  return {
    listMetadata(scope: SecretScope, ownerId = ""): Promise<SecretMetadata[]> {
      const normalizedOwner = scope === "instance" ? "" : ownerId;
      return db
        .select({
          id: secretEntry.id,
          scope: secretEntry.scope,
          ownerId: secretEntry.ownerId,
          name: secretEntry.name,
          keyVersion: secretEntry.keyVersion,
          suffix: secretEntry.suffix,
          createdAt: secretEntry.createdAt,
          updatedAt: secretEntry.updatedAt,
          lastUsedAt: secretEntry.lastUsedAt,
        })
        .from(secretEntry)
        .where(and(eq(secretEntry.scope, scope), eq(secretEntry.ownerId, normalizedOwner)))
        .orderBy(asc(secretEntry.name));
    },

    async getSealed(scope: SecretScope, ownerId: string, name: string) {
      const normalizedOwner = scope === "instance" ? "" : ownerId;
      const [row] = await db
        .select({
          id: secretEntry.id,
          sealedValue: secretEntry.sealedValue,
          keyVersion: secretEntry.keyVersion,
        })
        .from(secretEntry)
        .where(
          and(
            eq(secretEntry.scope, scope),
            eq(secretEntry.ownerId, normalizedOwner),
            eq(secretEntry.name, name),
          ),
        );
      return row ?? null;
    },

    async upsert(input: {
      scope: SecretScope;
      ownerId?: string;
      name: string;
      sealedValue: string;
      keyVersion: string;
      suffix: string;
    }): Promise<SecretMetadata> {
      const ownerId = input.scope === "instance" ? "" : (input.ownerId ?? "");
      const [row] = await db
        .insert(secretEntry)
        .values({
          id: randomUUID(),
          scope: input.scope,
          ownerId,
          name: input.name,
          sealedValue: input.sealedValue,
          keyVersion: input.keyVersion,
          suffix: input.suffix,
        })
        .onConflictDoUpdate({
          target: [secretEntry.scope, secretEntry.ownerId, secretEntry.name],
          set: {
            sealedValue: input.sealedValue,
            keyVersion: input.keyVersion,
            suffix: input.suffix,
          },
        })
        .returning({
          id: secretEntry.id,
          scope: secretEntry.scope,
          ownerId: secretEntry.ownerId,
          name: secretEntry.name,
          keyVersion: secretEntry.keyVersion,
          suffix: secretEntry.suffix,
          createdAt: secretEntry.createdAt,
          updatedAt: secretEntry.updatedAt,
          lastUsedAt: secretEntry.lastUsedAt,
        });
      return row!;
    },

    async touchLastUsed(id: string): Promise<void> {
      await db
        .update(secretEntry)
        .set({ lastUsedAt: sql`now()` })
        .where(eq(secretEntry.id, id));
    },

    async remove(scope: SecretScope, ownerId: string, name: string): Promise<boolean> {
      const normalizedOwner = scope === "instance" ? "" : ownerId;
      const rows = await db
        .delete(secretEntry)
        .where(
          and(
            eq(secretEntry.scope, scope),
            eq(secretEntry.ownerId, normalizedOwner),
            eq(secretEntry.name, name),
          ),
        )
        .returning({ id: secretEntry.id });
      return rows.length > 0;
    },
  };
}
