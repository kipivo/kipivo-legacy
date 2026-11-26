import { and, asc, eq, inArray, or } from "drizzle-orm";
import type { Database } from "./factory";
import { featureFlag } from "./schema";

export type FeatureFlagScope = "instance" | "org" | "user";

export interface FeatureFlagRecord {
  key: string;
  scope: FeatureFlagScope;
  targetId: string;
  enabled: boolean;
  description: string | null;
}

export function createFeatureFlagRepository(db: Database) {
  return {
    listAll(): Promise<FeatureFlagRecord[]> {
      return db
        .select({
          key: featureFlag.key,
          scope: featureFlag.scope,
          targetId: featureFlag.targetId,
          enabled: featureFlag.enabled,
          description: featureFlag.description,
        })
        .from(featureFlag)
        .orderBy(asc(featureFlag.key), asc(featureFlag.scope), asc(featureFlag.targetId));
    },

    findApplicable(
      keys: readonly string[],
      context: { orgId?: string | null; userId?: string | null },
    ): Promise<FeatureFlagRecord[]> {
      if (!keys.length) return Promise.resolve([]);
      const scopes = [and(eq(featureFlag.scope, "instance"), eq(featureFlag.targetId, ""))];
      if (context.orgId) {
        scopes.push(and(eq(featureFlag.scope, "org"), eq(featureFlag.targetId, context.orgId)));
      }
      if (context.userId) {
        scopes.push(and(eq(featureFlag.scope, "user"), eq(featureFlag.targetId, context.userId)));
      }
      return db
        .select({
          key: featureFlag.key,
          scope: featureFlag.scope,
          targetId: featureFlag.targetId,
          enabled: featureFlag.enabled,
          description: featureFlag.description,
        })
        .from(featureFlag)
        .where(and(inArray(featureFlag.key, [...keys]), or(...scopes)));
    },

    async setFlag(input: {
      key: string;
      scope: FeatureFlagScope;
      targetId?: string;
      enabled: boolean;
      description?: string | null;
    }): Promise<void> {
      const targetId = input.scope === "instance" ? "" : (input.targetId ?? "");
      await db
        .insert(featureFlag)
        .values({
          key: input.key,
          scope: input.scope,
          targetId,
          enabled: input.enabled,
          description: input.description ?? null,
        })
        .onConflictDoUpdate({
          target: [featureFlag.key, featureFlag.scope, featureFlag.targetId],
          set: {
            enabled: input.enabled,
            ...(input.description !== undefined ? { description: input.description } : {}),
          },
        });
    },

    async deleteFlag(key: string, scope: FeatureFlagScope, targetId = ""): Promise<boolean> {
      const normalizedTarget = scope === "instance" ? "" : targetId;
      const rows = await db
        .delete(featureFlag)
        .where(
          and(
            eq(featureFlag.key, key),
            eq(featureFlag.scope, scope),
            eq(featureFlag.targetId, normalizedTarget),
          ),
        )
        .returning({ key: featureFlag.key });
      return rows.length > 0;
    },
  };
}
