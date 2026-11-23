import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { afterEach, expect, it, vi } from "vitest";
import { checkGitHubAuthorization } from "./authorization";

const key = "test-authorization-encryption-key";
const credentials = { clientId: "github-app-client", clientSecret: "github-app-test-secret" };

async function binding() {
  return {
    accessToken: await symmetricEncrypt({ key, data: "expired-access-token" }),
    refreshToken: await symmetricEncrypt({ key, data: "current-refresh-token" }),
    refreshTokenExpiresAt: new Date(Date.now() + 60_000),
  };
}

afterEach(() => vi.unstubAllGlobals());

it("retains a newer authorization whose access token can still be refreshed", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(
      Response.json({
        access_token: "fresh-access-token",
        refresh_token: "fresh-refresh-token",
        expires_in: 3600,
        refresh_token_expires_in: 7200,
      }),
    );
  vi.stubGlobal("fetch", fetch);

  const result = await checkGitHubAuthorization(credentials, key, await binding());
  expect(result.status).toBe("refreshed");
  if (result.status !== "refreshed") throw new Error("Expected rotated credentials.");
  expect(await symmetricDecrypt({ key, data: result.tokens.accessToken })).toBe(
    "fresh-access-token",
  );
  expect(await symmetricDecrypt({ key, data: result.tokens.refreshToken })).toBe(
    "fresh-refresh-token",
  );
});

it("classifies a rejected refresh token separately from transient provider errors", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ error: "bad_refresh_token" }, { status: 400 }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ error: "server_error" }, { status: 503 }));
  vi.stubGlobal("fetch", fetch);

  const tokens = await binding();
  await expect(checkGitHubAuthorization(credentials, key, tokens)).resolves.toEqual({
    status: "revoked",
  });
  await expect(checkGitHubAuthorization(credentials, key, tokens)).rejects.toThrow(
    "GitHub token refresh failed.",
  );
});
