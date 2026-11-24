import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runnerHome } from "@kipivo/runtime/local/connection";

const defaultOrigin = "https://kipivo.com";
const cliClientId = "kipivo-cli";
const deviceGrantType = "urn:ietf:params:oauth:grant-type:device_code";
const credentialsFile = "credentials.json";

interface StoredCredentials {
  origin: string;
  accessToken: string;
  expiresAt?: string;
}

interface SessionInfo {
  origin: string;
  user: { id: string; name: string; email: string };
}

function isLoopbackHost(hostname: string) {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]"
  );
}

export function normalizeOrigin(input?: string): string {
  const raw = (input ?? process.env.KIPIVO_ORIGIN ?? defaultOrigin).trim();
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid origin URL: "${raw}".`);
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(`Origin must not include credentials, query, or fragment: "${raw}".`);
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new Error(`Origin must not include a path: "${raw}".`);
  }
  if (parsed.protocol === "https:") return parsed.origin;
  if (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname)) return parsed.origin;
  throw new Error("Origin must use HTTPS (HTTP is only allowed for localhost/loopback).");
}

function credentialsPath(home = runnerHome()) {
  return join(home, credentialsFile);
}

export async function readCredentials(home = runnerHome()): Promise<StoredCredentials | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(credentialsPath(home), "utf8"));
    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof (parsed as { origin?: unknown }).origin !== "string" ||
      typeof (parsed as { accessToken?: unknown }).accessToken !== "string"
    ) {
      return null;
    }
    const { origin, accessToken, expiresAt } = parsed as StoredCredentials;
    if (!accessToken.trim()) return null;
    return {
      origin: normalizeOrigin(origin),
      accessToken,
      ...(typeof expiresAt === "string" ? { expiresAt } : {}),
    };
  } catch {
    return null;
  }
}

async function saveCredentials(credentials: StoredCredentials, home = runnerHome()): Promise<void> {
  await mkdir(home, { recursive: true, mode: 0o700 });
  await chmod(home, 0o700);
  const target = credentialsPath(home);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, target);
}

async function clearCredentials(home = runnerHome()): Promise<boolean> {
  try {
    await rm(credentialsPath(home));
    return true;
  } catch {
    return false;
  }
}

function defaultSleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export async function loginWithDeviceFlow(options?: {
  origin?: string;
  home?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  onCode?: (info: {
    userCode: string;
    verificationUri: string;
    verificationUriComplete: string;
  }) => void;
}): Promise<SessionInfo | { origin: string }> {
  const origin = normalizeOrigin(options?.origin);
  const fetchImpl = options?.fetchImpl ?? fetch;
  const sleep = options?.sleep ?? defaultSleep;

  const codeResponse = await fetchImpl(`${origin}/api/auth/device/code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: cliClientId }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!codeResponse.ok) {
    throw new Error(`Could not start device login (${codeResponse.status}).`);
  }
  const codeData = (await codeResponse.json()) as {
    device_code?: unknown;
    user_code?: unknown;
    verification_uri?: unknown;
    verification_uri_complete?: unknown;
    expires_in?: unknown;
    interval?: unknown;
  };
  if (
    typeof codeData.device_code !== "string" ||
    typeof codeData.user_code !== "string" ||
    typeof codeData.verification_uri !== "string"
  ) {
    throw new Error("Server returned an unexpected device authorization response.");
  }

  const verificationUriComplete =
    typeof codeData.verification_uri_complete === "string"
      ? codeData.verification_uri_complete
      : `${codeData.verification_uri}?user_code=${encodeURIComponent(codeData.user_code)}`;
  options?.onCode?.({
    userCode: codeData.user_code,
    verificationUri: codeData.verification_uri,
    verificationUriComplete,
  });

  const expiresInSeconds =
    typeof codeData.expires_in === "number" && codeData.expires_in > 0 ? codeData.expires_in : 1800;
  let intervalSeconds =
    typeof codeData.interval === "number" && codeData.interval > 0 ? codeData.interval : 5;
  const deadline = Date.now() + expiresInSeconds * 1000;

  while (Date.now() < deadline) {
    await sleep(intervalSeconds * 1000);
    const tokenResponse = await fetchImpl(`${origin}/api/auth/device/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: deviceGrantType,
        device_code: codeData.device_code,
        client_id: cliClientId,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    const payload = (await tokenResponse.json().catch(() => ({}))) as {
      access_token?: unknown;
      expires_in?: unknown;
      error?: unknown;
      error_description?: unknown;
    };
    if (tokenResponse.ok && typeof payload.access_token === "string") {
      const expiresAt =
        typeof payload.expires_in === "number" && payload.expires_in > 0
          ? new Date(Date.now() + payload.expires_in * 1000).toISOString()
          : undefined;
      await saveCredentials(
        { origin, accessToken: payload.access_token, ...(expiresAt ? { expiresAt } : {}) },
        options?.home,
      );
      const session = await fetchSession(origin, payload.access_token, fetchImpl).catch(() => null);
      return session ?? { origin };
    }
    const err = typeof payload.error === "string" ? payload.error : "";
    if (err === "authorization_pending") continue;
    if (err === "slow_down") {
      intervalSeconds += 5;
      continue;
    }
    if (err === "access_denied") throw new Error("Device authorization was denied.");
    if (err === "expired_token") {
      throw new Error("Device code expired. Run `kipivo login` again.");
    }
    const description =
      typeof payload.error_description === "string"
        ? payload.error_description
        : "unexpected error";
    throw new Error(`Device login failed (${tokenResponse.status}): ${description}`);
  }

  throw new Error("Device code expired. Run `kipivo login` again.");
}

async function fetchSession(
  origin: string,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<SessionInfo | null> {
  const response = await fetchImpl(`${origin}/api/auth/get-session`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`Session check failed (${response.status}).`);
  const data = (await response.json()) as {
    user?: { id?: unknown; name?: unknown; email?: unknown };
  } | null;
  if (
    !data?.user ||
    typeof data.user.id !== "string" ||
    typeof data.user.name !== "string" ||
    typeof data.user.email !== "string"
  ) {
    return null;
  }
  return {
    origin,
    user: { id: data.user.id, name: data.user.name, email: data.user.email },
  };
}

export async function whoami(options?: {
  home?: string;
  fetchImpl?: typeof fetch;
}): Promise<SessionInfo | null> {
  const stored = await readCredentials(options?.home);
  if (!stored) return null;
  return fetchSession(stored.origin, stored.accessToken, options?.fetchImpl ?? fetch);
}

export async function logout(options?: {
  home?: string;
  fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const stored = await readCredentials(options?.home);
  if (!stored) return false;
  const fetchImpl = options?.fetchImpl ?? fetch;
  try {
    await fetchImpl(`${stored.origin}/api/auth/sign-out`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stored.accessToken}`,
        "Content-Type": "application/json",
      },
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Always remove local credentials even when the remote server is unreachable.
  }
  await clearCredentials(options?.home);
  return true;
}
