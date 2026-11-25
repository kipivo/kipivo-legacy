import { defaultFileQuotaBytes } from "@kipivo/account/files";
import { authEnv, resolveAuthSettings } from "@kipivo/auth/env";
import { cacheEnv, parseRedisUrl } from "@kipivo/cache/env";
import { dbEnv } from "@kipivo/db/env";
import { type createEnv, type Preset, z } from "@kipivo/env";
import { resolveStorageConfig, storageEnv } from "@kipivo/storage/env";

export const apiEnv = {
  id: "api",
  extends: [dbEnv, authEnv, storageEnv, cacheEnv],
  server: {
    API_TRUST_PROXY: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    DB_MIGRATE_ON_START: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    FILE_QUOTA_BYTES: z.coerce.number().int().positive().default(defaultFileQuotaBytes),
    METRICS_TOKEN: z
      .string()
      .regex(/^[A-Za-z0-9._~+/-]+=*$/)
      .optional(),
  },
} as const satisfies Preset;

type ApiEnv = ReturnType<typeof createEnv<typeof apiEnv>>;

export function resolveResourceConfig(env: ApiEnv) {
  const { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl } = env;
  const auth = resolveAuthSettings(env, Boolean(databaseUrl));
  const storage = resolveStorageConfig(env);
  if (redisUrl) parseRedisUrl(redisUrl);
  return {
    databaseUrl,
    redisUrl,
    auth,
    storage,
    fileQuotaBytes: env.FILE_QUOTA_BYTES,
    trustProxy: env.API_TRUST_PROXY,
    ...(env.METRICS_TOKEN ? { metricsToken: env.METRICS_TOKEN } : {}),
  };
}

export type ResourceConfig = ReturnType<typeof resolveResourceConfig>;
