import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { z } from "@kipivo/env";

export type GitHubCredentials = { clientId: string; clientSecret: string };
type TokenKey = Parameters<typeof symmetricDecrypt>[0]["key"];

const refreshedTokens = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  refresh_token_expires_in: z.number().int().positive(),
});

export async function checkGitHubAuthorization(
  credentials: GitHubCredentials,
  key: TokenKey,
  binding: { accessToken: string; refreshToken: string | null; refreshTokenExpiresAt: Date | null },
) {
  const { clientId, clientSecret } = credentials;
  const signal = AbortSignal.timeout(4_000);
  const accessToken = await symmetricDecrypt({ key, data: binding.accessToken });
  const response = await fetch(
    `https://api.github.com/applications/${encodeURIComponent(clientId)}/token`,
    {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "Kipivo",
      },
      body: JSON.stringify({ access_token: accessToken }),
    },
  );
  await response.body?.cancel();
  if (response.status === 200) return { status: "active" } as const;
  if (response.status !== 404) throw new Error("GitHub authorization check failed.");

  if (!binding.refreshToken || (binding.refreshTokenExpiresAt?.getTime() ?? Infinity) <= Date.now())
    return { status: "revoked" } as const;

  // An expired access token may still belong to a newer, valid authorization.
  const refresh = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    redirect: "error",
    signal,
    headers: { Accept: "application/json" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: await symmetricDecrypt({ key, data: binding.refreshToken }),
    }),
  });
  const body: unknown = await refresh.json();
  if (
    (refresh.ok || refresh.status === 400) &&
    body &&
    typeof body === "object" &&
    "error" in body &&
    body.error === "bad_refresh_token"
  )
    return { status: "revoked" } as const;
  if (!refresh.ok) throw new Error("GitHub token refresh failed.");
  const tokens = refreshedTokens.parse(body);
  const now = Date.now();
  return {
    status: "refreshed",
    tokens: {
      accessToken: await symmetricEncrypt({ key, data: tokens.access_token }),
      refreshToken: await symmetricEncrypt({ key, data: tokens.refresh_token }),
      accessTokenExpiresAt: new Date(now + tokens.expires_in * 1000),
      refreshTokenExpiresAt: new Date(now + tokens.refresh_token_expires_in * 1000),
    },
  } as const;
}
