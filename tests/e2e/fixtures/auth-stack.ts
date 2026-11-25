import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { createTestDatabase } from "./database";
import { availablePorts, healthy, launch, launchBuiltApi, repoRoot } from "./process";
import { startObjectStorage } from "./resources";

export const authSecret = "kipivo-auth-e2e-disposable-database-secret";
export const githubWebhookSecret = "kipivo-github-e2e-webhook-signing-secret";
export const authPreload = join(repoRoot, "tests/e2e/fixtures/auth-preload.mjs");

export function nativeProof() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export interface AuthStackState {
  origin: string;
  database: Awaited<ReturnType<typeof createTestDatabase>>;
  firstAdmin: APIRequestContext;
  inbox: string;
  assignAdminRole(id: string): Promise<void>;
}

export function registerAuthStack({
  objectStorage = false,
  fileQuotaBytes,
}: { objectStorage?: boolean; fileQuotaBytes?: number } = {}): AuthStackState {
  let api: ReturnType<typeof launch> | undefined;
  let web: ReturnType<typeof launch> | undefined;
  let origin = "";
  let database!: Awaited<ReturnType<typeof createTestDatabase>>;
  let firstAdmin!: APIRequestContext;
  let inbox = "";
  let storage: Awaited<ReturnType<typeof startObjectStorage>> | undefined;

  test.beforeAll(async ({ playwright }, testInfo) => {
    if (objectStorage) {
      testInfo.setTimeout(390_000);
      storage = await startObjectStorage();
    }
    const [apiPort, webPort] = await availablePorts(2);
    const apiOrigin = `http://127.0.0.1:${apiPort}`;
    origin = `http://127.0.0.1:${webPort}`;
    inbox = await mkdtemp(join(tmpdir(), "kipivo-email-test-"));
    database = await createTestDatabase();
    api = launchBuiltApi(
      apiPort,
      {
        DATABASE_URL: database.url,
        DB_MIGRATE_ON_START: "true",
        AUTH_URL: origin,
        AUTH_SECRET: authSecret,
        API_TRUST_PROXY: "true",
        GOOGLE_CLIENT_ID: "test-google",
        GOOGLE_CLIENT_SECRET: "test-google-secret",
        GITHUB_CLIENT_ID: "test-github",
        GITHUB_CLIENT_SECRET: "test-github-secret",
        GITHUB_AUTH_MODE: "github-app",
        GITHUB_WEBHOOK_SECRET: githubWebhookSecret,
        E2E_MAIL_FILE: join(inbox, "last.json"),
        ...(fileQuotaBytes === undefined ? {} : { FILE_QUOTA_BYTES: String(fileQuotaBytes) }),
        ...(storage && {
          S3_ENDPOINT: storage.settings.endpoint,
          S3_BUCKET: storage.settings.bucket,
          S3_REGION: storage.settings.region,
          S3_ACCESS_KEY_ID: storage.settings.accessKeyId,
          S3_SECRET_ACCESS_KEY: storage.settings.secretAccessKey,
        }),
      },
      authPreload,
    );
    await api.waitFor(
      async () => (await fetch(`${apiOrigin}/readyz`, { signal: AbortSignal.timeout(2000) })).ok,
    );
    web = launch([".output/server/index.mjs"], join(repoRoot, "apps/web"), {
      PORT: String(webPort),
      HOST: "127.0.0.1",
      API_ORIGIN: apiOrigin,
    });
    await web.waitFor(() => healthy(origin));
    firstAdmin = await playwright.request.newContext({
      baseURL: origin,
      extraHTTPHeaders: { Origin: origin, "X-Forwarded-For": "198.51.100.30" },
    });
    const credentials = {
      name: "First Administrator",
      email: `first-${randomUUID()}@example.com`,
      password: randomUUID(),
    };
    expect((await firstAdmin.post("/api/v1/setup", { data: credentials })).status()).toBe(200);
    expect((await firstAdmin.post("/api/auth/sign-in/email", { data: credentials })).status()).toBe(
      200,
    );
  });

  test.afterAll(async () => {
    try {
      await firstAdmin?.dispose();
      await web?.stop();
      await api?.stop();
      await database?.drop();
      if (inbox) await rm(inbox, { recursive: true, force: true });
    } finally {
      await storage?.stop();
    }
  });

  return {
    get origin() {
      return origin;
    },
    get database() {
      return database;
    },
    get firstAdmin() {
      return firstAdmin;
    },
    get inbox() {
      return inbox;
    },
    async assignAdminRole(id: string) {
      const response = await firstAdmin.put(`/api/v1/admin/accounts/${id}/role`, {
        data: { role: "admin" },
      });
      expect(response.status(), await response.text()).toBe(200);
    },
  };
}
