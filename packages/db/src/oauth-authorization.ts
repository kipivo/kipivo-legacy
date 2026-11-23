import { and, eq, isNull } from "drizzle-orm";
import type { Database } from "./factory";
import { account, oauthWebhookDelivery } from "./schema";

type Tokens = Pick<
  typeof account.$inferSelect,
  "accessToken" | "accessTokenExpiresAt" | "refreshToken" | "refreshTokenExpiresAt"
>;

type Authorization =
  | { status: "active" }
  | { status: "refreshed"; tokens: Tokens }
  | { status: "revoked" };

export function createOAuthAuthorizationRepository(database: Database, providerId: string) {
  return {
    async needsReauthorization(userId: string) {
      const [revocation] = await database
        .select({ id: account.id })
        .from(account)
        .innerJoin(oauthWebhookDelivery, eq(oauthWebhookDelivery.revokedAccountId, account.id))
        .where(
          and(
            eq(oauthWebhookDelivery.providerId, providerId),
            eq(account.providerId, providerId),
            eq(account.userId, userId),
            isNull(account.accessToken),
          ),
        )
        .limit(1);
      return Boolean(revocation);
    },

    async processRevocation(
      deliveryId: string,
      providerAccountId: string,
      checkAuthorization: (tokens: Tokens & { accessToken: string }) => Promise<Authorization>,
    ) {
      await database.transaction(async (tx) => {
        const [receipt] = await tx
          .insert(oauthWebhookDelivery)
          .values({ providerId, deliveryId })
          .onConflictDoNothing()
          .returning({ deliveryId: oauthWebhookDelivery.deliveryId });
        if (!receipt) return;

        // Serialize authorization checks with OAuth token updates on this binding.
        const [binding] = await tx
          .select({
            id: account.id,
            accessToken: account.accessToken,
            accessTokenExpiresAt: account.accessTokenExpiresAt,
            refreshToken: account.refreshToken,
            refreshTokenExpiresAt: account.refreshTokenExpiresAt,
          })
          .from(account)
          .where(and(eq(account.providerId, providerId), eq(account.accountId, providerAccountId)))
          .for("update");
        if (!binding?.accessToken) return;

        const result = await checkAuthorization({ ...binding, accessToken: binding.accessToken });
        if (result.status === "active") return;
        if (result.status === "refreshed") {
          await tx.update(account).set(result.tokens).where(eq(account.id, binding.id));
          return;
        }

        await tx
          .update(account)
          .set({
            accessToken: null,
            accessTokenExpiresAt: null,
            refreshToken: null,
            refreshTokenExpiresAt: null,
          })
          .where(eq(account.id, binding.id));
        await tx
          .update(oauthWebhookDelivery)
          .set({ revokedAccountId: binding.id })
          .where(
            and(
              eq(oauthWebhookDelivery.providerId, providerId),
              eq(oauthWebhookDelivery.deliveryId, deliveryId),
            ),
          );
      });
    },
  };
}
