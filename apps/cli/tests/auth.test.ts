import { afterEach, describe, expect, it } from "bun:test";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loginWithDeviceFlow, logout, normalizeOrigin, readCredentials, whoami } from "../src/auth";

const tempDirs: string[] = [];

async function makeTempHome() {
  const dir = await mkdtemp(join(tmpdir(), "kipivo-cli-auth-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe("normalizeOrigin", () => {
  it("accepts HTTPS origins and loopback HTTP origins", () => {
    expect(normalizeOrigin("https://kipivo.com/")).toBe("https://kipivo.com");
    expect(normalizeOrigin("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeOrigin("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000");
  });

  it("rejects remote HTTP origins and origins with paths", () => {
    expect(() => normalizeOrigin("http://kipivo.example")).toThrow("HTTPS");
    expect(() => normalizeOrigin("https://kipivo.example/auth")).toThrow("path");
  });
});

describe("CLI device flow auth", () => {
  it("completes login with polling, stores 0600 credentials in 0700 dir, reads whoami, and logs out", async () => {
    const home = await makeTempHome();
    const sleeps: number[] = [];
    let pollAttempt = 0;
    let signedOut = false;

    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url === "https://kipivo.example/api/auth/device/code") {
        return Response.json({
          device_code: "dev-code-123",
          user_code: "ABCD1234",
          verification_uri: "https://kipivo.example/device",
          verification_uri_complete: "https://kipivo.example/device?user_code=ABCD1234",
          expires_in: 600,
          interval: 2,
        });
      }
      if (url === "https://kipivo.example/api/auth/device/token") {
        pollAttempt++;
        if (pollAttempt === 1) {
          return Response.json({ error: "authorization_pending" }, { status: 400 });
        }
        if (pollAttempt === 2) {
          return Response.json({ error: "slow_down" }, { status: 400 });
        }
        return Response.json({
          access_token: "session-token-xyz",
          token_type: "Bearer",
          expires_in: 3600,
        });
      }
      if (url === "https://kipivo.example/api/auth/get-session") {
        const auth = new Headers(init?.headers).get("authorization");
        if (auth === "Bearer session-token-xyz" && !signedOut) {
          return Response.json({
            user: { id: "user-1", name: "Ada Lovelace", email: "ada@kipivo.example" },
            session: { id: "sess-1" },
          });
        }
        return Response.json(null);
      }
      if (url === "https://kipivo.example/api/auth/sign-out") {
        signedOut = true;
        return Response.json({ success: true });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const shown: string[] = [];
    const result = await loginWithDeviceFlow({
      origin: "https://kipivo.example",
      home,
      fetchImpl: mockFetch,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      onCode: ({ userCode }) => {
        shown.push(userCode);
      },
    });

    expect(shown).toEqual(["ABCD1234"]);
    expect(sleeps).toEqual([2000, 2000, 7000]);
    expect(result).toEqual({
      origin: "https://kipivo.example",
      user: { id: "user-1", name: "Ada Lovelace", email: "ada@kipivo.example" },
    });

    const dirStat = await stat(home);
    expect(dirStat.mode & 0o777).toBe(0o700);
    const fileStat = await stat(join(home, "credentials.json"));
    expect(fileStat.mode & 0o777).toBe(0o600);

    expect(await readCredentials(home)).toMatchObject({
      origin: "https://kipivo.example",
      accessToken: "session-token-xyz",
    });

    expect(await whoami({ home, fetchImpl: mockFetch })).toEqual({
      origin: "https://kipivo.example",
      user: { id: "user-1", name: "Ada Lovelace", email: "ada@kipivo.example" },
    });

    expect(await logout({ home, fetchImpl: mockFetch })).toBe(true);
    expect(signedOut).toBe(true);
    expect(await readCredentials(home)).toBeNull();
    expect(await whoami({ home, fetchImpl: mockFetch })).toBeNull();
  });
});
