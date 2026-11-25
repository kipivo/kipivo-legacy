import { createEnv, type RuntimeEnv } from "@kipivo/env";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { apiEnv, resolveResourceConfig } from "../env";
import { createRuntime } from "./resources";

const factories = vi.hoisted(() => ({
  auth: vi.fn(),
  cache: vi.fn(),
  database: vi.fn(),
  storage: vi.fn(),
}));

vi.mock("../app", { spy: true });
vi.mock("@kipivo/auth/runtime", () => ({ createAuthRuntime: factories.auth }));
vi.mock("@kipivo/cache/factory", () => ({ createCache: factories.cache }));
vi.mock("@kipivo/db/factory", () => ({ createDatabase: factories.database }));
vi.mock("@kipivo/storage/factory", () => ({ createObjectStorage: factories.storage }));

const configuredEnv = {
  DATABASE_URL: "postgresql://db.example/kipivo",
  AUTH_URL: "https://app.example/",
  AUTH_SECRET: " auth-test-secret-long-enough-for-validation ",
  REDIS_URL: "redis://cache.example",
  S3_ENDPOINT: "https://s3.example",
  S3_BUCKET: "kipivo",
  S3_REGION: "us-east-1",
  S3_ACCESS_KEY_ID: "test-key",
  S3_SECRET_ACCESS_KEY: " storage-test-secret ",
} satisfies RuntimeEnv;

async function createConfiguredRuntime(overrides: RuntimeEnv = {}) {
  const env = createEnv(apiEnv, { runtimeEnv: { ...configuredEnv, ...overrides } });
  return createRuntime(resolveResourceConfig(env));
}

const closeAuth = vi.fn();
const closeDatabase = vi.fn();
const closeCache = vi.fn();
const disposeStorage = vi.fn();
const db = {};

beforeEach(() => {
  vi.resetAllMocks();
  factories.database.mockReturnValue({
    db,
    repositories: {
      accounts: {},
      jobs: { oldestPendingEmailSeconds: vi.fn(async () => 0) },
      files: {
        queueExpiredUploads: vi.fn(async () => 0),
        claimPendingDeletions: vi.fn(async () => []),
      },
      cleanup: { purgeExpiredAuthRecords: vi.fn(async () => {}) },
      apiKeys: {
        list: vi.fn(),
        insert: vi.fn(),
        revoke: vi.fn(),
        findActiveByDigest: vi.fn(),
        isActive: vi.fn(),
      },
      setup: { initialize: vi.fn(), isOpen: vi.fn() },
    },
    ready: vi.fn(),
    close: closeDatabase,
  });
  factories.auth.mockReturnValue({
    auth: {},
    email: {},
    emailJobs: { drain: vi.fn(async () => {}) },
    close: closeAuth,
  });
  factories.cache.mockReturnValue({
    get: vi.fn(async () => null),
    getAndDelete: vi.fn(async () => null),
    subscribeSignal: vi.fn(async () => () => {}),
    publishSignal: vi.fn(async () => {}),
    increment: vi.fn(async () => 1),
    set: vi.fn(async () => {}),
    delete: vi.fn(async () => {}),
    consumeRateLimit: vi.fn(async () => ({
      allowed: true,
      count: 1,
      remaining: 99,
      msBeforeNext: 10_000,
    })),
    close: closeCache,
  });
  factories.storage.mockReturnValue({ dispose: disposeStorage });
});

describe("API resource lifecycle", () => {
  it("keeps optional resources disabled when their environment values are unset", async () => {
    const env = createEnv(apiEnv, {
      runtimeEnv: { DATABASE_URL: "  ", S3_BUCKET: "", REDIS_URL: " " },
    });
    const resources = await createRuntime(resolveResourceConfig(env));
    const statuses = await Promise.all(
      ["/healthz", "/readyz", "/api/auth/get-session", "/api/v1/accounts/me"].map(async (path) => {
        const response = await resources.fetch(new Request(`http://localhost${path}`));
        return response.status;
      }),
    );
    expect(statuses).toEqual([200, 503, 503, 503]);
    expect(factories.cache).not.toHaveBeenCalled();
    expect(factories.storage).not.toHaveBeenCalled();
    await resources.close();
  });

  it("validates authentication and storage configuration before creating clients", async () => {
    await expect(createConfiguredRuntime({ AUTH_SECRET: " " })).rejects.toThrow(
      "Set DATABASE_URL, AUTH_URL, and AUTH_SECRET together.",
    );
    await expect(createConfiguredRuntime({ S3_SECRET_ACCESS_KEY: " " })).rejects.toThrow(
      "Set S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY together.",
    );
    await expect(createConfiguredRuntime({ AUTH_URL: "https://app.example/auth" })).rejects.toThrow(
      "AUTH_URL must be the public Web HTTP(S) origin.",
    );
    await expect(createConfiguredRuntime({ AUTH_SECRET: "short" })).rejects.toThrow(
      "AUTH_SECRET must be at least 32 characters.",
    );
    await expect(
      createConfiguredRuntime({ AUTH_TRUSTED_ORIGINS: "https://*.app.example" }),
    ).rejects.toThrow("AUTH_TRUSTED_ORIGINS must be a comma-separated list of HTTP(S) origins.");
    await expect(
      createConfiguredRuntime({
        AUTH_TRUSTED_ORIGINS: "https://not-app.example",
        AUTH_COOKIE_DOMAIN: "app.example",
      }),
    ).rejects.toThrow(
      "AUTH_COOKIE_DOMAIN must be a shared parent hostname of the trusted Web origins.",
    );
    await expect(createConfiguredRuntime({ GOOGLE_CLIENT_ID: "test-google" })).rejects.toThrow(
      "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET together.",
    );
    await expect(createConfiguredRuntime({ AUTH_COOKIE_CACHE_MAX_AGE: "0" })).rejects.toThrow(
      "AUTH_COOKIE_CACHE_MAX_AGE must be an integer between 1 and 300 seconds.",
    );
    await expect(createConfiguredRuntime({ AUTH_COOKIE_CACHE_MAX_AGE: "301" })).rejects.toThrow(
      "AUTH_COOKIE_CACHE_MAX_AGE must be an integer between 1 and 300 seconds.",
    );
    await expect(createConfiguredRuntime({ REDIS_URL: "https://cache.example" })).rejects.toThrow(
      "REDIS_URL must be a Redis TCP URL",
    );
    await expect(createConfiguredRuntime({ S3_BUCKET: "bad bucket" })).rejects.toThrow(
      "S3_BUCKET must be a valid S3 bucket name.",
    );
    expect(factories.database).not.toHaveBeenCalled();
    expect(factories.cache).not.toHaveBeenCalled();
    expect(factories.storage).not.toHaveBeenCalled();
  });

  it("normalizes the auth origin and passes the configured inputs to the factories", async () => {
    const resources = await createConfiguredRuntime({
      GITHUB_CLIENT_ID: "test-github",
      GITHUB_CLIENT_SECRET: "test-github-secret",
      AUTH_TRUSTED_ORIGINS: " https://www.app.example/, https://app.example:443 ",
      AUTH_COOKIE_DOMAIN: ".APP.EXAMPLE",
    });
    try {
      expect(factories.database).toHaveBeenCalledWith(configuredEnv.DATABASE_URL);
      expect(factories.auth).toHaveBeenCalledWith(
        factories.database.mock.results[0].value,
        {
          baseURL: "https://app.example",
          secret: configuredEnv.AUTH_SECRET,
          trustedOrigins: ["https://app.example", "https://www.app.example"],
          cookieDomain: "app.example",
          socialProviders: {
            github: { clientId: "test-github", clientSecret: "test-github-secret" },
          },
        },
        {
          manageEmailJobs: false,
          notifyEmailJobs: expect.any(Function),
          afterDeleteUser: expect.any(Function),
          rateLimitStorage: expect.objectContaining({ consume: expect.any(Function) }),
          secondaryStorage: expect.objectContaining({
            get: expect.any(Function),
            getAndDelete: expect.any(Function),
            increment: expect.any(Function),
            set: expect.any(Function),
            delete: expect.any(Function),
          }),
        },
      );
      expect(vi.mocked(createApp).mock.lastCall?.[0]).toMatchObject({
        rateLimit: expect.objectContaining({ consume: expect.any(Function) }),
        authentication: {
          cookiePrefix: "kipivo.shared",
          trustedOrigins: ["https://app.example", "https://www.app.example"],
        },
      });
      expect(factories.cache).toHaveBeenCalledWith(configuredEnv.REDIS_URL);
      expect(factories.storage).toHaveBeenCalledWith({
        endpoint: configuredEnv.S3_ENDPOINT,
        bucket: configuredEnv.S3_BUCKET,
        region: configuredEnv.S3_REGION,
        accessKeyId: configuredEnv.S3_ACCESS_KEY_ID,
        secretAccessKey: configuredEnv.S3_SECRET_ACCESS_KEY,
      });
    } finally {
      await resources.close();
    }
  });

  it("closes previously created clients when resource initialization fails", async () => {
    const cause = new Error("Storage configuration rejected");
    factories.storage.mockImplementation(() => {
      throw cause;
    });

    await expect(createConfiguredRuntime()).rejects.toBe(cause);
    expect(closeDatabase).toHaveBeenCalledOnce();
    expect(closeCache).toHaveBeenCalledOnce();
    expect(disposeStorage).not.toHaveBeenCalled();
  });

  it("reads the RPC session through the Better Auth API and relays its cookies", async () => {
    const cookies = ["session=renewed; Path=/; HttpOnly", "old=; Path=/; Max-Age=0"];
    const responseHeaders = new Headers();
    for (const value of cookies) responseHeaders.append("Set-Cookie", value);
    const getSession = vi.fn(async () => ({ headers: responseHeaders, response: null }));
    const handler = vi.fn();
    factories.auth.mockReturnValue({
      auth: { api: { getSession }, handler },
      email: {},
      emailJobs: { drain: vi.fn(async () => {}) },
      close: closeAuth,
    });
    const runtime = await createConfiguredRuntime();
    try {
      const request = new Request("http://localhost/rpc/auth/session/get", {
        method: "POST",
        headers: { Cookie: "session=example", "Content-Type": "application/json" },
        body: "{}",
      });
      const response = await runtime.fetch(request);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ json: null });
      expect(response.headers.getSetCookie()).toEqual(cookies);
      expect(getSession).toHaveBeenCalledExactlyOnceWith({
        headers: request.headers,
        returnHeaders: true,
      });
      expect(handler).not.toHaveBeenCalled();
    } finally {
      await runtime.close();
    }
  });

  it("releases all clients if the HTTP app fails to initialize", async () => {
    const cause = new Error("HTTP app initialization failed");
    vi.mocked(createApp).mockImplementationOnce(() => {
      throw cause;
    });

    await expect(createConfiguredRuntime()).rejects.toBe(cause);
    expect(closeDatabase).toHaveBeenCalledOnce();
    expect(closeCache).toHaveBeenCalledOnce();
    expect(disposeStorage).toHaveBeenCalledOnce();
  });

  it("keeps the database available until auth has finished its pending work", async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    closeAuth.mockReturnValue(pending);
    const runtime = await createConfiguredRuntime();
    const closing = runtime.close();
    await vi.waitFor(() => expect(closeAuth).toHaveBeenCalledOnce());
    expect(closeDatabase).not.toHaveBeenCalled();
    finish();
    await closing;
    expect(closeDatabase).toHaveBeenCalledOnce();
  });

  it("shares one shutdown across concurrent calls", async () => {
    const resources = await createConfiguredRuntime();
    const closing = resources.close();

    expect(resources.close()).toBe(closing);
    await closing;
    expect(closeDatabase).toHaveBeenCalledOnce();
    expect(closeCache).toHaveBeenCalledOnce();
    expect(disposeStorage).toHaveBeenCalledOnce();
  });

  it("retains the startup error when cleanup fails", async () => {
    const cause = new Error("Storage initialization failed");
    const cleanupError = new Error("Database shutdown failed");
    factories.storage.mockImplementation(() => {
      throw cause;
    });
    closeDatabase.mockRejectedValueOnce(cleanupError);

    await expect(createConfiguredRuntime()).rejects.toMatchObject({
      errors: [cause, { errors: [cleanupError] }],
    });
    expect(closeDatabase).toHaveBeenCalledOnce();
    expect(closeCache).toHaveBeenCalledOnce();
  });
});
