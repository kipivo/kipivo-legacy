import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import type { createDatabase } from "@kipivo/db/factory";
import { jwtVerify, SignJWT } from "jose";
import type { AuthSettings } from "./env";

type Repository = ReturnType<typeof createDatabase>["repositories"]["apiKeys"];
type KeyRecord = Awaited<ReturnType<Repository["list"]>>[number];
const keyLifetime = 90 * 24 * 60 * 60 * 1000;
const tokenLifetime = 5 * 60;
const tokenType = "kipivo-access+jwt";
const audience = "kipivo-api";
const scheme = "HS256";

function digest(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

function describe({ createdAt, expiresAt, ...key }: KeyRecord) {
  return { ...key, createdAt: createdAt.toISOString(), expiresAt: expiresAt.toISOString() };
}

export function createApiKeyService(
  repository: Repository,
  { baseURL, secret }: Pick<AuthSettings, "baseURL" | "secret">,
) {
  const issuer = new URL(baseURL).origin;
  const signingKey = createHmac("sha256", secret).update("kipivo-api-access-token:v1").digest();

  return {
    async list(ownerId: string) {
      return (await repository.list(ownerId)).map(describe);
    },
    async create(ownerId: string, sessionId: string, { name }: { name: string }) {
      const key = `kp_${randomBytes(32).toString("base64url")}`;
      const record = await repository.insert(sessionId, {
        id: randomUUID(),
        userId: ownerId,
        name,
        digest: digest(key),
        suffix: key.slice(-4),
        expiresAt: new Date(Date.now() + keyLifetime),
      });
      if (record) return { ...describe(record), key };
    },
    revoke: repository.revoke,
    async exchange(authorization: string) {
      const key = /^ApiKey (kp_[A-Za-z0-9_-]{43})$/i.exec(authorization)?.[1];
      if (!key) return;
      const record = await repository.findActiveByDigest(digest(key));
      if (!record) return;

      const now = Math.floor(Date.now() / 1000);
      const expires = Math.min(now + tokenLifetime, Math.floor(record.expiresAt.getTime() / 1000));
      if (expires <= now) return;
      const accessToken = await new SignJWT({ api_key_id: record.id })
        .setProtectedHeader({ alg: scheme, typ: tokenType })
        .setIssuer(issuer)
        .setAudience(audience)
        .setSubject(record.ownerId)
        .setIssuedAt(now)
        .setExpirationTime(expires)
        .sign(signingKey);
      return {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: expires - now,
      } as const;
    },
    async getActorId(authorization: string) {
      const token = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(
        authorization,
      )?.[1];
      if (!token || token.length > 2048) return;
      const verified = await jwtVerify(token, signingKey, {
        algorithms: [scheme],
        typ: tokenType,
        issuer,
        audience,
        requiredClaims: ["sub", "iat", "exp", "api_key_id"],
        maxTokenAge: tokenLifetime,
      }).catch(() => undefined);
      const owner = verified?.payload.sub;
      const id = verified?.payload.api_key_id;
      if (!owner || typeof id !== "string") return;
      if (await repository.isActive(owner, id)) return owner;
    },
  };
}

export type ApiKeyService = ReturnType<typeof createApiKeyService>;
