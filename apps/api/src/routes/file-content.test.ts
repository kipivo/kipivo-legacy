import { maxFileBytes } from "@kipivo/account/files";
import { createRequestIdentity } from "@kipivo/auth/session";
import { FileQuotaExceededError, FileStorageError, type FileSpace } from "@kipivo/core/files";
import { configureLogger } from "@kipivo/logger";
import type { ProcedureServices } from "@kipivo/orpc";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { Authentication } from "../runtime/services";

const trustedOrigin = "https://app.example";
const wrongOrigin = "https://other.example";
const sessionCookie = "kipivo.session_token=test-session";
const actorId = "signed-in-account";
const sampleId = "550e8400-e29b-41d4-a716-446655440000";

function stubFileApp() {
  const files: FileSpace = {
    list: vi.fn<FileSpace["list"]>(),
    upload: vi.fn<FileSpace["upload"]>(),
    download: vi.fn<FileSpace["download"]>(),
    remove: vi.fn<FileSpace["remove"]>(),
    drainPendingDeletions: vi.fn<FileSpace["drainPendingDeletions"]>(),
  };
  const getSession = vi.fn<Parameters<typeof createRequestIdentity>[0]["api"]["getSession"]>(
    async ({ headers }) => ({
      headers: null,
      response:
        headers.get("cookie") === sessionCookie
          ? {
              user: { id: actorId, name: "Test", email: "test@example.com" },
              session: { id: "session", expiresAt: new Date("2026-12-01T00:00:00.000Z") },
            }
          : null,
    }),
  );
  const authentication: Authentication = {
    handle: async () => new Response(null, { status: 204 }),
    identify: (headers: Headers, outgoing: Headers) =>
      createRequestIdentity({ api: { getSession } }, headers, outgoing),
    trustedOrigins: [trustedOrigin],
    cookiePrefix: "kipivo",
  };
  const procedures = { files } as unknown as ProcedureServices;
  return { app: createApp({ authentication, procedures }), files, getSession };
}

describe("file content routes", () => {
  beforeAll(() => {
    vi.stubEnv("NODE_ENV", "test");
    try {
      configureLogger("api");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("rejects uploads when file storage is unavailable or unauthenticated", async () => {
    const unavailable = await createApp().request("/api/v1/files?name=a.bin", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: new Uint8Array([1]),
    });
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get("cache-control")).toBe("no-store");

    const { app, files } = stubFileApp();
    const anonymous = await app.request("/api/v1/files?name=a.bin", {
      method: "POST",
      headers: { Origin: trustedOrigin, "Content-Type": "application/octet-stream" },
      body: new Uint8Array([1]),
    });
    expect(anonymous.status).toBe(401);
    expect(files.upload).not.toHaveBeenCalled();
  });

  it("validates Origin, Content-Type parameters, and file name before accepting uploads", async () => {
    const { app, files } = stubFileApp();
    const created = {
      id: sampleId,
      name: "report.bin",
      size: 3,
      createdAt: "2026-11-24T10:30:00.000Z",
    };
    vi.mocked(files.upload).mockResolvedValue(created);

    const badOrigin = await app.request("/api/v1/files?name=report.bin", {
      method: "POST",
      headers: {
        Cookie: sessionCookie,
        Origin: wrongOrigin,
        "Content-Type": "application/octet-stream",
      },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(badOrigin.status).toBe(403);

    const badType = await app.request("/api/v1/files?name=report.bin", {
      method: "POST",
      headers: { Cookie: sessionCookie, Origin: trustedOrigin, "Content-Type": "text/plain" },
      body: "abc",
    });
    expect(badType.status).toBe(415);

    const badName = await app.request("/api/v1/files?name=..", {
      method: "POST",
      headers: {
        Cookie: sessionCookie,
        Origin: trustedOrigin,
        "Content-Type": "application/octet-stream",
        "Content-Length": String(maxFileBytes + 1),
      },
      body: new Uint8Array([1]),
    });
    expect(badName.status).toBe(400);

    const accepted = await app.request("/api/v1/files?name=report.bin", {
      method: "POST",
      headers: {
        Cookie: sessionCookie,
        Origin: trustedOrigin,
        "Content-Type": "Application/Octet-Stream; charset=binary",
      },
      body: new Uint8Array([1, 2, 3]),
    });
    expect(accepted.status).toBe(201);
    expect(accepted.headers.get("location")).toBe(`/api/v1/files/${sampleId}/content`);
    expect(await accepted.json()).toEqual(created);
    expect(files.upload).toHaveBeenCalledTimes(1);
  });

  it("streams GET with Content-Length and does not open a stream on HEAD", async () => {
    const { app, files } = stubFileApp();
    vi.mocked(files.download).mockResolvedValue({
      name: "文件.bin",
      size: 4,
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3, 4]));
          controller.close();
        },
      }),
    });

    const head = await app.request(`/api/v1/files/${sampleId}/content`, {
      method: "HEAD",
      headers: { Cookie: sessionCookie },
    });
    expect(head.status).toBe(405);
    expect(head.headers.get("allow")).toBe("GET");
    expect(files.download).not.toHaveBeenCalled();

    const get = await app.request(`/api/v1/files/${sampleId}/content`, {
      method: "GET",
      headers: { Cookie: sessionCookie },
    });
    expect(get.status).toBe(200);
    expect(get.headers.get("content-type")).toBe("application/octet-stream");
    expect(get.headers.get("content-length")).toBe("4");
    expect(get.headers.get("content-disposition")).toMatch(/^attachment; .*filename\*=UTF-8''/);
    expect(get.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await get.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it("returns the quota error separately from the per-file limit", async () => {
    const { app, files } = stubFileApp();
    vi.mocked(files.upload).mockRejectedValueOnce(new FileQuotaExceededError());
    const response = await app.request("/api/v1/files?name=a.bin", {
      method: "POST",
      headers: {
        Cookie: sessionCookie,
        Origin: trustedOrigin,
        "Content-Type": "application/octet-stream",
      },
      body: new Uint8Array([1]),
    });
    expect(response.status).toBe(409);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ code: "FILE_QUOTA_EXCEEDED" });
  });

  it("maps FileStorageError to 503 on both upload and download", async () => {
    const { app, files } = stubFileApp();
    vi.mocked(files.upload).mockRejectedValue(new FileStorageError(new Error("s3 down")));
    vi.mocked(files.download).mockRejectedValue(new FileStorageError(new Error("s3 down")));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const upload = await app.request("/api/v1/files?name=a.bin", {
        method: "POST",
        headers: {
          Cookie: sessionCookie,
          Origin: trustedOrigin,
          "Content-Type": "application/octet-stream",
        },
        body: new Uint8Array([1]),
      });
      expect(upload.status).toBe(503);

      const download = await app.request(`/api/v1/files/${sampleId}/content`, {
        method: "GET",
        headers: { Cookie: sessionCookie },
      });
      expect(download.status).toBe(503);
    } finally {
      spy.mockRestore();
    }
  });
});
