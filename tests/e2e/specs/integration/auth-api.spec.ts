import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { createApiClient } from "@kipivo/orpc/client";
import { expect, test, type APIRequestContext } from "@playwright/test";
import postgres from "postgres";
import { authSecret, nativeProof, registerAuthStack } from "../../fixtures/auth-stack";
import { launch, repoRoot } from "../../fixtures/process";

const stack = registerAuthStack();

test("standalone database and authentication use the configured pool", async () => {
  const probe = launch(
    [
      "--no-env-file",
      "-e",
      `import assert from "node:assert/strict";
import { createAuth } from "@kipivo/auth/factory";
import { createDatabase } from "@kipivo/db/factory";

assert.equal(typeof createAuth, "function");
assert.equal(typeof createDatabase, "function");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { database } = await import("@kipivo/db");
assert.ok(database);
const { auth, closeAuth } = await import("@kipivo/auth");
try {
  const leases = await Promise.all(Array.from({ length: 10 }, () => database.db.$client.reserve()));
  try {
    await assert.rejects(database.db.$client.begin(async () => {}), { code: "QUEUE_TIMEOUT" });
  } finally {
    for (const lease of leases) lease.release();
  }
  assert.ok(auth);
  assert.equal(await database.ready(), true);
  const { configApp,configKey } = await import("@kipivo/db/schema");
  const definitions=await database.db.select().from(configKey);
  assert.ok(definitions.some(row=>row.key==="admin_setup" && row.scope==="instance" && row.editor==="system" && row.defaultValue===null));
  for (const key of ["not_registered", "account_display"]) {
    await assert.rejects(database.db.insert(configApp).values({key,value:{}}).execute(), err=>err.cause?.code==="23503");
  }
  const email = \`e2e-\${crypto.randomUUID()}@example.com\`;
  const result = await auth.api.signUpEmail({
    body: { name: "Kipivo E2E", email, password: "kipivo-test-password-123" },
  });
  assert.equal(result.user.email, email);
} finally {
  await closeAuth();
  await database.close();
}`,
    ],
    join(repoRoot, "apps/api"),
    {
      TEST_DATABASE_URL: stack.database.url,
      DATABASE_URL: "invalid-database-config",
      AUTH_URL: stack.origin,
      AUTH_SECRET: authSecret,
    },
  );
  try {
    const { code, output } = await probe.waitForExit();
    expect(code, output).toBe(0);
  } finally {
    await probe.stop();
  }
});

test("email authentication persists and revokes sessions through Web", async ({ request }) => {
  const url = `${stack.origin}/api/auth`;
  const email = `e2e-${randomUUID()}@example.com`;
  const password = "kipivo-test-password-123";
  const signUpData = { name: "Kipivo E2E", email, password };
  const headers = { Origin: stack.origin, "X-Forwarded-For": "198.51.100.10" };
  const requestId = `auth-${randomUUID()}`;

  expect(await (await request.get(`${url}/get-session`)).json()).toBeNull();
  const signUp = await request.post(`${url}/sign-up/email`, {
    headers: { ...headers, "X-Request-Id": requestId },
    data: signUpData,
  });
  expect(signUp.status(), await signUp.text()).toBe(200);
  expect(signUp.headers()["x-request-id"]).toBe(requestId);
  expect(
    signUp
      .headersArray()
      .some(({ name, value }) => name.toLowerCase() === "set-cookie" && value.includes("HttpOnly")),
  ).toBe(true);
  const duplicate = await request.post(`${url}/sign-up/email`, { headers, data: signUpData });
  expect(duplicate.status(), await duplicate.text()).toBe(422);
  expect(await duplicate.json()).toMatchObject({
    code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
  });
  const signedIn = await (await request.get(`${url}/get-session`)).json();
  expect(signedIn.user.email).toBe(email);
  expect(signedIn.session.ipAddress).toBe("198.51.100.10");
  const { cookies } = await request.storageState();
  const authenticatedCookie = cookies.map(({ name, value }) => `${name}=${value}`).join("; ");

  const rejected = await request.post(`${url}/sign-out`, {
    headers: { Origin: "https://untrusted.example" },
    data: {},
  });
  expect(rejected.status()).toBe(403);
  expect((await (await request.get(`${url}/get-session`)).json()).user.email).toBe(email);

  expect((await request.post(`${url}/sign-out`, { headers, data: {} })).status()).toBe(200);
  expect(await (await request.get(`${url}/get-session`)).json()).toBeNull();
  expect(
    await (
      await request.get(`${url}/get-session`, {
        headers: { Cookie: authenticatedCookie },
      })
    ).json(),
  ).toBeNull();
  const wrongPassword = await request.post(`${url}/sign-in/email`, {
    headers,
    data: { email, password: "wrong-password-123" },
  });
  expect(wrongPassword.status()).toBe(401);
  // The typed transport and the native Better Auth endpoints share the same cookie jar.
  const rpc = `${stack.origin}/rpc/auth`;
  const login = await request.post(`${url}/sign-in/email`, {
    headers,
    data: { email, password },
  });
  expect(login.status(), await login.text()).toBe(200);
  expect(login.headers()["cache-control"]).toBe("no-store");
  const readSession = () => request.post(`${rpc}/session/get`, { data: {} });
  const current = await (await readSession()).json();
  expect(current).toEqual({
    json: {
      user: {
        id: expect.any(String),
        name: "Kipivo E2E",
        email,
        emailVerified: false,
        twoFactorEnabled: false,
      },
      session: { id: expect.any(String), expiresAt: expect.any(String) },
    },
  });
  const expiresSoon = new Date(Date.now() + 60 * 60 * 1000);
  const sql = postgres(stack.database.url, { max: 1 });
  try {
    const aged = await sql`
      UPDATE auth_session SET expires_at = ${expiresSoon} WHERE id = ${current.json.session.id}
    `;
    expect(aged.count).toBe(1);
  } finally {
    await sql.end();
  }
  const refreshed = await readSession();
  expect(refreshed.status()).toBe(200);
  expect(refreshed.headersArray()).toContainEqual({
    name: expect.stringMatching(/^set-cookie$/i),
    value: expect.stringMatching(/^kipivo\.session_token=.*;\s*HttpOnly\b/i),
  });
  const renewed = await refreshed.json();
  expect(renewed.json.session.id).toBe(current.json.session.id);
  expect(Date.parse(renewed.json.session.expiresAt)).toBeGreaterThan(expiresSoon.valueOf());
  expect((await request.post(`${url}/sign-out`, { headers, data: {} })).status()).toBe(200);
  expect(await (await readSession()).json()).toEqual({ json: null });
});

test("device revocation requires a fresh session and checks device ownership", async ({
  request,
  playwright,
}) => {
  const origin = stack.origin;
  const current = request;
  const other = await playwright.request.newContext();
  try {
    const credentials = {
      email: `devices-${randomUUID()}@example.test`,
      name: "Device owner",
      password: randomUUID(),
    };
    const headers = { Origin: origin, "X-Forwarded-For": "198.51.100.119" };
    const listUrl = `${origin}/api/auth/devices`;
    const revokeUrl = `${listUrl}/revoke`;
    expect((await current.get(listUrl)).status()).toBe(401);
    expect(
      (
        await current.post(`${origin}/api/auth/sign-up/email`, { headers, data: credentials })
      ).status(),
    ).toBe(200);
    expect(
      (
        await other.post(`${origin}/api/auth/sign-in/email`, { headers, data: credentials })
      ).status(),
    ).toBe(200);

    const readDevices = await current.get(listUrl);
    expect(readDevices.status()).toBe(200);
    const devices = await readDevices.json();
    expect(devices).toHaveLength(2);
    for (const device of devices)
      expect(Object.keys(device).sort()).toEqual(["expiresAt", "id", "userAgent"]);
    const [{ id: currentSessionId }, { id: otherId }] = devices;
    const revoke = (body: object) =>
      current.post(revokeUrl, { headers, data: { currentSessionId, ...body } });
    expect(
      (await current.post(revokeUrl, { data: { type: "other", currentSessionId } })).status(),
    ).toBe(403);
    const [adminDevice] = await (await stack.firstAdmin.get(listUrl)).json();
    expect((await revoke({ type: "single", id: adminDevice.id })).status()).toBe(404);
    expect((await revoke({ type: "single", id: currentSessionId })).status()).toBe(400);
    expect((await revoke({ type: "other", currentSessionId: otherId })).status()).toBe(409);

    const sql = postgres(stack.database.url, { max: 1 });
    try {
      await sql`update auth_session set created_at = now() - interval '25 hours' where id = ${currentSessionId}`;
    } finally {
      await sql.end();
    }

    for (const [path, data] of [
      ["/devices/revoke", { type: "other", currentSessionId }],
      ["/revoke-other-sessions", {}],
      ["/revoke-sessions", {}],
      ["/revoke-session", { token: "unused" }],
    ] as const) {
      const response = await current.post(`${origin}/api/auth${path}`, { headers, data });
      expect(response.status()).toBe(403);
      expect(await response.json()).toMatchObject({ code: "SESSION_NOT_FRESH" });
    }
  } finally {
    await other.dispose();
  }
});

test("RPC and REST enforce roles and publish the same API contract through Web", async ({
  request: admin,
  playwright,
}) => {
  const rest = `${stack.origin}/api/v1`;
  const accounts = `${rest}/admin/accounts`;
  const audit = `${rest}/admin/audit-logs`;
  const detailsUrl = (id: string) => `${accounts}/${id}`;
  const roleUrl = (id: string) => `${accounts}/${id}/role`;
  const sessionsUrl = (id: string) => `${accounts}/${id}/sessions`;
  const headers = { Origin: stack.origin };
  const password = "kipivo-test-password-123";
  const member = await playwright.request.newContext();

  const directoryName = `Directory ${randomUUID()}`;
  async function signUp(request: APIRequestContext, suffix: string) {
    const response = await request.post(`${stack.origin}/api/auth/sign-up/email`, {
      headers,
      data: {
        name: `${directoryName} ${suffix}`,
        email: `rbac-${randomUUID()}@example.com`,
        password,
        role: "admin",
      },
    });
    expect(response.status(), await response.text()).toBe(200);
    const { user } = (await response.json()) as {
      user: { id: string; email: string; name: string };
    };
    return { id: user.id, email: user.email, name: user.name };
  }

  try {
    const publicClient = createApiClient(stack.origin);
    expect(await publicClient.system.ping()).toEqual({ ok: true });
    await expect(publicClient.accounts.me.get()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
      defined: true,
    });
    const anonymous = await admin.get(`${rest}/accounts/me`);
    expect(anonymous.status()).toBe(401);
    expect(anonymous.headers()["cache-control"]).toBe("no-store");
    expect((await admin.get(`${rest}/account/me`)).status()).toBe(404);
    expect((await admin.get(audit)).status()).toBe(401);
    expect((await admin.delete(sessionsUrl(randomUUID()), { headers })).status()).toBe(401);

    const specification = await admin.get(`${stack.origin}/api/openapi.json`);
    expect(specification.status(), await specification.text()).toBe(200);
    expect(await specification.json()).toMatchObject({
      openapi: expect.stringMatching(/^3\.1\./),
      servers: [{ url: "/api/v1" }],
      paths: {
        "/system/ping": { get: { responses: { "200": expect.any(Object) } } },
        "/accounts/me": {
          get: {
            security: [{ sessionCookie: [] }, { secureSessionCookie: [] }, { apiBearer: [] }],
            responses: { "401": expect.any(Object) },
          },
        },
        "/admin/accounts": {
          get: {
            parameters: expect.arrayContaining([
              expect.objectContaining({ name: "limit", in: "query" }),
              expect.objectContaining({ name: "query", in: "query" }),
              expect.objectContaining({ name: "role", in: "query" }),
              expect.objectContaining({ name: "verification", in: "query" }),
            ]),
          },
        },
        "/admin/accounts/{id}": {
          get: { responses: { "403": expect.any(Object), "404": expect.any(Object) } },
        },
        "/admin/accounts/{id}/sessions": {
          delete: { responses: { "403": expect.any(Object), "404": expect.any(Object) } },
        },
        "/admin/accounts/{id}/sign-in-links": {
          post: { responses: { "403": expect.any(Object), "429": expect.any(Object) } },
        },
        "/admin/accounts/{id}/role": {
          put: {
            requestBody: expect.any(Object),
            responses: { "403": expect.any(Object), "404": expect.any(Object) },
          },
        },
        "/admin/audit-logs": {
          get: {
            parameters: expect.arrayContaining([
              expect.objectContaining({ name: "action", in: "query" }),
              expect.objectContaining({ name: "cursor", in: "query" }),
            ]),
          },
        },
      },
    });

    const adminAccount = await signUp(admin, "owner");
    const memberAccount = await signUp(member, "M%_\\");
    expect(await (await member.get(`${rest}/accounts/me`)).json()).toEqual({
      ...memberAccount,
      settings: { menuLabel: "name" },
      role: "member",
      permissions: ["account.read"],
    });
    expect((await admin.get(accounts)).status()).toBe(403);
    expect((await member.get(accounts, { params: { query: memberAccount.email } })).status()).toBe(
      403,
    );
    expect((await member.get(detailsUrl(adminAccount.id))).status()).toBe(403);
    const forbiddenRevocation = await member.delete(sessionsUrl(adminAccount.id), { headers });
    expect(forbiddenRevocation.status(), await forbiddenRevocation.text()).toBe(403);
    expect(
      (await member.put(roleUrl(adminAccount.id), { headers, data: { role: "admin" } })).status(),
    ).toBe(403);

    const personal = `${rest}/accounts/me/settings`;
    expect((await member.put(personal, { headers, data: { menuLabel: "email" } })).status()).toBe(
      200,
    );
    expect(await (await member.get(personal)).json()).toEqual({ menuLabel: "email" });
    expect(await (await admin.get(personal)).json()).toEqual({ menuLabel: "name" });
    expect(
      (
        await member.put(personal, {
          headers,
          data: { menuLabel: "email", userId: adminAccount.id },
        })
      ).status(),
    ).toBe(400);
    const directory = `${rest}/admin/settings/directory`;
    expect((await member.get(directory)).status()).toBe(403);
    expect((await member.get(audit)).status()).toBe(403);
    expect((await member.put(directory, { headers, data: { pageSize: 1 } })).status()).toBe(403);
    await stack.assignAdminRole(adminAccount.id);

    const { cookies } = await admin.storageState();
    const adminClient = createApiClient(stack.origin, {
      headers: {
        ...headers,
        Cookie: cookies.map(({ name, value }) => `${name}=${value}`).join("; "),
      },
    });
    expect(await adminClient.accounts.me.get()).toMatchObject({
      ...adminAccount,
      role: "admin",
      permissions: [
        "account.read",
        "accounts.read",
        "accounts.roles.update",
        "accounts.sessions.revoke",
        "accounts.sign_in_links.send",
        "settings.manage",
        "audit.read",
      ],
    });
    expect(await adminClient.admin.settings.directory.get()).toEqual({ pageSize: 25 });
    await adminClient.admin.settings.directory.update({ pageSize: 1 });
    expect((await adminClient.admin.accounts.list({})).items).toHaveLength(1);
    await adminClient.admin.settings.directory.update({ pageSize: 25 });
    const directoryAudit = await admin.get(audit, {
      params: { action: "settings.directory_saved", limit: 1 },
    });
    expect(directoryAudit.status()).toBe(200);
    const savedDirectory = await directoryAudit.json();
    expect(savedDirectory).toMatchObject({
      items: [
        {
          actorId: adminAccount.id,
          actorName: adminAccount.name,
          event: { action: "settings.directory_saved", pageSize: 25 },
        },
      ],
      nextCursor: savedDirectory.items[0]?.id,
    });
    const olderSetting = await adminClient.admin.auditLogs.list({
      action: "settings.directory_saved",
      cursor: savedDirectory.nextCursor,
      limit: 1,
    });
    expect(olderSetting).toMatchObject({
      items: [{ event: { action: "settings.directory_saved", pageSize: 1 } }],
      nextCursor: null,
    });
    expect((await admin.get(audit, { params: { cursor: "9223372036854775808" } })).status()).toBe(
      400,
    );
    const sender = "audit-sender@example.com";
    const key = "fixture-audit-email-key";
    await adminClient.admin.settings.email.update({ enabled: false, from: sender, apiKey: key });
    const savedEmail = await adminClient.admin.auditLogs.list({ action: "settings.email_saved" });
    expect(savedEmail.items).toHaveLength(1);
    expect(savedEmail.items[0]?.event).toEqual({
      action: "settings.email_saved",
      enabled: false,
      hasApiKey: true,
    });
    expect(JSON.stringify(savedEmail)).not.toContain(sender);
    expect(JSON.stringify(savedEmail)).not.toContain(key);
    await adminClient.admin.settings.email.update({ enabled: false, from: null, apiKey: null });
    await expect(
      adminClient.admin.accounts.signInLinks.create({ id: memberAccount.id }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
    const firstPage = await admin.get(`${accounts}?limit=1`);
    expect(firstPage.status(), await firstPage.text()).toBe(200);
    const { items, nextCursor } = await firstPage.json();
    expect(items).toHaveLength(1);
    expect(nextCursor).toBe(items[0].id);
    const secondPage = await adminClient.admin.accounts.list({ cursor: nextCursor, limit: 1 });
    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.items[0]?.id).not.toBe(nextCursor);
    expect((await admin.get(`${accounts}?limit=0`)).status()).toBe(400);
    const query = `  ${directoryName.toUpperCase()}  `;
    const filtered = await adminClient.admin.accounts.list({ query, limit: 1 });
    expect(filtered.items).toHaveLength(1);
    expect(filtered.nextCursor).toBe(filtered.items[0]!.id);
    const last = await adminClient.admin.accounts.list({
      query,
      limit: 1,
      cursor: filtered.nextCursor!,
    });
    expect(last.items).toHaveLength(1);
    expect(last.nextCursor).toBeNull();
    expect([filtered.items[0]!.id, last.items[0]!.id]).toEqual(
      [adminAccount.id, memberAccount.id].sort(),
    );
    for (const text of [memberAccount.email.toUpperCase(), "%", "_", "\\"]) {
      const response = await admin.get(accounts, { params: { query: text } });
      expect(await response.json()).toEqual({
        items: [{ ...memberAccount, role: "member" }],
        nextCursor: null,
      });
    }
    expect((await admin.get(accounts, { params: { query: "x".repeat(129) } })).status()).toBe(400);

    const details = await admin.get(detailsUrl(memberAccount.id));
    expect(details.status(), await details.text()).toBe(200);
    expect(await details.json()).toEqual({
      ...memberAccount,
      role: "member",
      emailVerified: false,
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      signInMethods: ["credential"],
      activeSessions: 1,
    });
    expect((await admin.get(detailsUrl(randomUUID()))).status()).toBe(404);
    expect(
      await adminClient.admin.accounts.list({ query, role: "member", verification: "unverified" }),
    ).toEqual({ items: [{ ...memberAccount, role: "member" }], nextCursor: null });
    expect(
      await adminClient.admin.accounts.list({ query, role: "member", verification: "verified" }),
    ).toEqual({ items: [], nextCursor: null });

    const secondDevice = await playwright.request.newContext();
    try {
      const signIn = await secondDevice.post(`${stack.origin}/api/auth/sign-in/email`, {
        headers: { ...headers, "X-Forwarded-For": "198.51.100.42" },
        data: { email: memberAccount.email, password },
      });
      expect(signIn.status(), await signIn.text()).toBe(200);
      expect(await adminClient.admin.accounts.get({ id: memberAccount.id })).toMatchObject({
        activeSessions: 2,
      });
      expect((await admin.delete(sessionsUrl(memberAccount.id))).status()).toBe(403);
      expect((await admin.delete(sessionsUrl(adminAccount.id), { headers })).status()).toBe(403);
      expect((await admin.delete(sessionsUrl(randomUUID()), { headers })).status()).toBe(404);

      const revocation = await admin.delete(sessionsUrl(memberAccount.id), { headers });
      expect(revocation.status(), await revocation.text()).toBe(200);
      expect(await revocation.json()).toEqual({ revoked: 2 });
      expect((await member.get(`${rest}/accounts/me`)).status()).toBe(401);
      expect(
        await (await secondDevice.get(`${stack.origin}/api/auth/get-session`)).json(),
      ).toBeNull();
      expect(await adminClient.admin.accounts.sessions.revoke({ id: memberAccount.id })).toEqual({
        revoked: 0,
      });
      expect(await adminClient.admin.accounts.get({ id: memberAccount.id })).toMatchObject({
        activeSessions: 0,
      });
      expect(
        await adminClient.admin.auditLogs.list({ action: "account.sessions_revoked" }),
      ).toMatchObject({
        items: [
          {
            actorId: adminAccount.id,
            targetName: memberAccount.name,
            event: { action: "account.sessions_revoked", targetId: memberAccount.id, count: 2 },
          },
        ],
        nextCursor: null,
      });
      const signInAgain = await member.post(`${stack.origin}/api/auth/sign-in/email`, {
        headers: { ...headers, "X-Forwarded-For": "198.51.100.43" },
        data: { email: memberAccount.email, password },
      });
      expect(signInAgain.status(), await signInAgain.text()).toBe(200);
    } finally {
      await secondDevice.dispose();
    }

    const promote = { role: "admin" };
    const crossOrigin = await admin.put(roleUrl(memberAccount.id), {
      headers: { Origin: "https://untrusted.example" },
      data: promote,
    });
    expect(crossOrigin.status()).toBe(403);
    expect((await admin.put(roleUrl(memberAccount.id), { data: promote })).status()).toBe(403);
    expect(
      (await admin.put(roleUrl(adminAccount.id), { headers, data: { role: "member" } })).status(),
    ).toBe(403);
    expect((await admin.put(roleUrl(randomUUID()), { headers, data: promote })).status()).toBe(404);
    expect(
      (await admin.put(roleUrl(memberAccount.id), { headers, data: { role: "owner" } })).status(),
    ).toBe(400);

    await expect(
      adminClient.admin.accounts.role.update({ id: memberAccount.id, role: "admin" }),
    ).resolves.toEqual({
      ...memberAccount,
      role: "admin",
    });
    expect((await member.get(accounts)).status()).toBe(200);
    const roleAudit = await adminClient.admin.auditLogs.list({
      action: "account.role_changed",
      limit: 1,
    });
    expect(roleAudit.items[0]).toMatchObject({
      actorId: adminAccount.id,
      targetName: memberAccount.name,
      event: {
        action: "account.role_changed",
        before: "member",
        after: "admin",
        targetId: memberAccount.id,
      },
    });
    await adminClient.admin.accounts.role.update({ id: memberAccount.id, role: "admin" });
    expect(
      await adminClient.admin.auditLogs.list({ action: "account.role_changed", limit: 1 }),
    ).toEqual(roleAudit);
    expect(
      (await admin.put(roleUrl(memberAccount.id), { headers, data: { role: "member" } })).status(),
    ).toBe(200);
    expect((await member.get(accounts)).status()).toBe(403);

    expect((await admin.put(roleUrl(memberAccount.id), { headers, data: promote })).status()).toBe(
      200,
    );
    const competingDemotions = await Promise.all([
      admin.put(roleUrl(memberAccount.id), { headers, data: { role: "member" } }),
      member.put(roleUrl(adminAccount.id), { headers, data: { role: "member" } }),
    ]);
    expect(competingDemotions.map((response) => response.status()).sort()).toEqual([200, 403]);
  } finally {
    await member.dispose();
  }
});

test("personal board writes are owner-only and preserve the latest revision", async ({
  request,
}) => {
  const admin = (await (await stack.firstAdmin.get("/api/v1/accounts/me")).json()) as {
    id: string;
  };
  const path = (id: string) => `/api/v1/accounts/${id}/board`;
  expect((await request.get(`${stack.origin}${path(admin.id)}`)).status()).toBe(401);
  expect((await request.get(`${stack.origin}${path(admin.id)}/watch?revision=0`)).status()).toBe(
    401,
  );
  const headers = { Origin: stack.origin, "X-Forwarded-For": "198.51.100.89" };
  expect(
    (
      await request.put(`${stack.origin}${path(admin.id)}`, {
        headers,
        data: { revision: 0, tasks: [] },
      })
    ).status(),
  ).toBe(401);
  const signUp = await request.post(`${stack.origin}/api/auth/sign-up/email`, {
    headers,
    data: {
      name: "Board owner",
      email: `board-${randomUUID()}@example.com`,
      password: randomUUID(),
    },
  });
  expect(signUp.status(), await signUp.text()).toBe(200);
  const { user: owner } = (await signUp.json()) as { user: { id: string } };
  const url = `${stack.origin}${path(owner.id)}`;
  expect((await request.get(`${stack.origin}${path(admin.id)}`)).status()).toBe(403);
  expect((await stack.firstAdmin.get(path(owner.id))).status()).toBe(403);
  expect((await stack.firstAdmin.get(`${path(owner.id)}/watch?revision=0`)).status()).toBe(403);
  expect(
    (await stack.firstAdmin.put(path(owner.id), { data: { revision: 0, tasks: [] } })).status(),
  ).toBe(403);
  expect(await (await request.get(url)).json()).toEqual({ revision: 0, tasks: [] });
  expect((await request.get(`${url}/watch?revision=-1`)).status()).toBe(400);
  const changed = { changed: true, retryAfterMs: expect.any(Number) };
  const emptyWatch = await request.get(`${url}/watch?revision=1`);
  expect(emptyWatch.status()).toBe(200);
  expect(emptyWatch.headers()["cache-control"]).toBe("no-store");
  expect(await emptyWatch.json()).toEqual(changed);
  expect((await request.put(url, { data: { revision: 0, tasks: [] } })).status()).toBe(403);

  const task = { id: "first-task", title: "Private task", note: "", stage: "todo" };
  const responses = await Promise.all([
    request.put(url, { headers, data: { revision: 0, tasks: [task] } }),
    request.put(url, {
      headers,
      data: { revision: 0, tasks: [{ ...task, title: "Other draft" }] },
    }),
  ]);
  expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
  const accepted = await responses.find((response) => response.ok())!.json();
  expect(accepted).toMatchObject({
    revision: 1,
    tasks: [expect.objectContaining({ id: task.id })],
  });
  const watch = await request.post(`${stack.origin}/rpc/accounts/board/watch`, {
    data: { json: { id: owner.id, revision: 0 } },
  });
  expect(watch.status()).toBe(200);
  expect(await watch.json()).toEqual({ json: changed });
  expect(await (await request.get(url)).json()).toEqual(accepted);
  const saved = await request.put(url, { headers, data: { revision: 1, tasks: [] } });
  expect(saved.status(), await saved.text()).toBe(200);
  expect(await saved.json()).toEqual({ revision: 2, tasks: [] });
  expect((await request.put(url, { headers, data: { revision: 1, tasks: [task] } })).status()).toBe(
    409,
  );
  expect(await (await stack.firstAdmin.get(path(admin.id))).json()).toEqual({
    revision: 0,
    tasks: [],
  });
});

test("API keys exchange for scoped JWTs and revoke access immediately", async ({ request }) => {
  const path = "/api/v1/accounts/me/api-keys";
  const exchange = `${stack.origin}/api/v1/auth/token`;
  const me = `${stack.origin}/api/v1/accounts/me`;
  expect((await request.post(exchange)).status()).toBe(401);
  const created = await stack.firstAdmin.post(path, { data: { name: "Report script" } });
  expect(created.status(), await created.text()).toBe(200);
  const { key, ...meta } = (await created.json()) as { id: string; key: string; suffix: string };
  expect(key).toMatch(/^kp_[A-Za-z0-9_-]{43}$/);
  expect(meta.suffix).toBe(key.slice(-4));
  expect(await (await stack.firstAdmin.get(path)).json()).toEqual([meta]);

  const apiKeyHeader = { Authorization: `ApiKey ${key}` };
  const minted = await request.post(exchange, { headers: apiKeyHeader });
  expect(minted.status(), await minted.text()).toBe(200);
  expect(minted.headers()["cache-control"]).toBe("no-store");
  expect(minted.headers()["set-cookie"]).toBeUndefined();
  const issued = await minted.json();
  expect(issued).toEqual({
    access_token: expect.any(String),
    token_type: "Bearer",
    expires_in: 300,
  });
  const tokenHeaders = { Authorization: `Bearer ${issued.access_token}` };

  const profile = await (await stack.firstAdmin.get("/api/v1/accounts/me")).json();
  const scopedProfile = { ...profile, permissions: ["account.read"] };
  expect(await (await request.get(me, { headers: tokenHeaders })).json()).toEqual(scopedProfile);
  expect(await createApiClient(stack.origin, { headers: tokenHeaders }).accounts.me.get()).toEqual(
    scopedProfile,
  );
  expect((await request.get(me, { headers: { Authorization: `Bearer ${key}` } })).status()).toBe(
    401,
  );
  expect(
    (
      await request.get(`${stack.origin}/api/v1/admin/accounts`, { headers: tokenHeaders })
    ).status(),
  ).toBe(401);
  expect((await request.get(`${stack.origin}${path}`, { headers: tokenHeaders })).status()).toBe(
    401,
  );
  for (const watchPath of [`/accounts/${profile.id}/board/watch`, "/orgs/team/board/watch"]) {
    expect(
      (
        await request.get(`${stack.origin}/api/v1${watchPath}?revision=0`, {
          headers: tokenHeaders,
        })
      ).status(),
    ).toBe(401);
  }
  expect((await request.post(exchange, { headers: tokenHeaders })).status()).toBe(401);
  const [header, payload, signature] = issued.access_token.split(".") as [string, string, string];
  const altered = `${header}.${payload}.${signature.startsWith("A") ? "B" : "A"}${signature.slice(1)}`;
  expect(
    (await request.get(me, { headers: { Authorization: `Bearer ${altered}` } })).status(),
  ).toBe(401);

  const sql = postgres(stack.database.url, { max: 1 });
  try {
    const [row] = await sql`SELECT digest FROM personal_api_key WHERE id = ${meta.id}`;
    expect(row?.digest).toMatch(/^[a-f0-9]{64}$/);
    expect(row?.digest).not.toBe(key);
    expect((await stack.firstAdmin.delete(`${path}/${meta.id}`)).status()).toBe(200);
    expect((await request.get(me, { headers: tokenHeaders })).status()).toBe(401);
    expect((await request.post(exchange, { headers: apiKeyHeader })).status()).toBe(401);

    const beforeVerification = await stack.firstAdmin.post(path, {
      data: { name: "Verification test" },
    });
    expect(beforeVerification.status(), await beforeVerification.text()).toBe(200);
    const pending = await beforeVerification.json();
    const pendingHeader = { Authorization: `ApiKey ${pending.key}` };
    expect((await request.post(exchange, { headers: pendingHeader })).status()).toBe(200);
    await sql`UPDATE auth_user SET email_verified = NOT email_verified WHERE id = ${profile.id}`;
    expect((await request.post(exchange, { headers: pendingHeader })).status()).toBe(401);
    expect(await (await stack.firstAdmin.get(path)).json()).toMatchObject([
      { id: pending.id, active: false },
    ]);
  } finally {
    await sql.end();
  }
});

test("desktop authorization pins its callback and rejects expired grants", async ({ request }) => {
  const { verifier, challenge } = nativeProof();
  const account = await (await stack.firstAdmin.get("/api/v1/accounts/me")).json();
  const body = {
    client_id: "desktop",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: randomUUID(),
    account_id: account.id,
  };
  const path = "/api/auth/native/authorize";
  expect(
    (
      await request.post(`${stack.origin}${path}`, {
        data: body,
        headers: { Origin: stack.origin },
      })
    ).status(),
  ).toBe(401);
  expect(
    (
      await stack.firstAdmin.post(path, {
        data: body,
        headers: { Origin: "https://wrong.example" },
      })
    ).status(),
  ).toBe(403);
  for (const invalid of [
    { client_id: "unknown" },
    { code_challenge_method: "plain" },
    { redirect_uri: "https://wrong.example" },
  ]) {
    expect((await stack.firstAdmin.post(path, { data: { ...body, ...invalid } })).ok()).toBe(false);
  }
  const issued = await stack.firstAdmin.post(path, { data: body });
  expect(issued.status(), await issued.text()).toBe(200);
  const callback = new URL((await issued.json()).callback);
  expect(`${callback.protocol}//${callback.host}${callback.pathname}`).toBe(
    "kipivo-desktop://auth/callback",
  );
  const sql = postgres(stack.database.url, { max: 1 });
  try {
    const updated =
      await sql`UPDATE auth_verification SET expires_at = now() - interval '1 second' WHERE identifier LIKE ${`native-login:desktop:%:${challenge}`}`;
    expect(updated.count).toBe(1);
  } finally {
    await sql.end();
  }
  expect(
    (
      await request.post(`${stack.origin}/api/auth/native/exchange`, {
        data: {
          client_id: "desktop",
          code: callback.searchParams.get("code"),
          code_verifier: verifier,
        },
      })
    ).status(),
  ).toBe(400);
  expect((await request.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(401);
});

test("OAuth 2.1 discovery, JWKS, and MCP challenge respond over Web", async ({ request }) => {
  const authServer = await request.get(`${stack.origin}/.well-known/oauth-authorization-server`);
  expect(authServer.status(), await authServer.text()).toBe(200);
  expect(await authServer.json()).toMatchObject({
    issuer: expect.any(String),
    jwks_uri: expect.stringContaining("/api/auth/jwks"),
  });

  const oidc = await request.get(`${stack.origin}/.well-known/openid-configuration`);
  expect(oidc.status(), await oidc.text()).toBe(200);

  const protectedResource = await request.get(
    `${stack.origin}/.well-known/oauth-protected-resource`,
  );
  expect(protectedResource.status(), await protectedResource.text()).toBe(200);
  expect(await protectedResource.json()).toMatchObject({
    resource: stack.origin,
    authorization_servers: [stack.origin],
    scopes_supported: expect.arrayContaining(["board:read", "board:write", "files:read"]),
  });

  for (const name of ["unknown-document", "openid-configuration/extra"]) {
    const missing = await request.get(`${stack.origin}/.well-known/${name}`, {
      headers: { Accept: "text/html" },
    });
    expect(missing.status()).toBe(404);
    expect(missing.headers()["content-type"]).toContain("text/html");
  }

  const jwks = await request.get(`${stack.origin}/api/auth/jwks`);
  expect(jwks.status(), await jwks.text()).toBe(200);
  expect(await jwks.json()).toMatchObject({ keys: expect.any(Array) });

  const mcpUnauthorized = await request.post(`${stack.origin}/mcp`, {
    data: { jsonrpc: "2.0", id: 1, method: "ping" },
  });
  expect(mcpUnauthorized.status()).toBe(401);
  expect(mcpUnauthorized.headers()["www-authenticate"]).toContain(
    `resource_metadata="${stack.origin}/.well-known/oauth-protected-resource"`,
  );
});

test("MCP clients must authorize new scopes through OAuth after upgrading", async ({ request }) => {
  const redirectUri = "https://mcp-client.example.test/callback";
  const registered = await stack.firstAdmin.post("/api/auth/oauth2/create-client", {
    data: {
      client_name: "MCP permissions test",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  const client = (await registered.json()) as { client_id: string; scope: string };
  expect(client.scope.split(" ")).toEqual(["openid", "profile", "email", "offline_access"]);

  const exchange = (form: Record<string, string>) =>
    request.post(`${stack.origin}/api/auth/oauth2/token`, {
      form: { client_id: client.client_id, resource: stack.origin, ...form },
    });

  async function authorize(scope: string) {
    const { challenge, verifier } = nativeProof();
    const state = randomUUID();
    const query = new URLSearchParams({
      client_id: client.client_id,
      response_type: "code",
      redirect_uri: redirectUri,
      resource: stack.origin,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state,
      scope,
    });
    const start = await stack.firstAdmin.get(`/api/auth/oauth2/authorize?${query}`, {
      maxRedirects: 0,
    });
    expect(start.status(), await start.text()).toBe(302);
    const consent = new URL(start.headers().location!, stack.origin);
    expect(consent.pathname, consent.searchParams.get("error_description") ?? "").toBe(
      "/oauth/consent",
    );
    expect(consent.searchParams.get("scope")).toBe(scope);
    const approved = await stack.firstAdmin.post("/api/auth/oauth2/consent", {
      data: { accept: true, oauth_query: consent.search.slice(1) },
    });
    expect(approved.ok(), await approved.text()).toBe(true);
    const callback = new URL((await approved.json()).url);
    expect(callback.searchParams.get("state")).toBe(state);
    const code = callback.searchParams.get("code");
    expect(code).toBeTruthy();
    const result = await exchange({
      grant_type: "authorization_code",
      code: code!,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    });
    expect(result.ok(), await result.text()).toBe(true);
    return (await result.json()) as { access_token: string; refresh_token?: string };
  }

  const call = (token: string, name: string, args: Record<string, string> = {}) =>
    request.post(`${stack.origin}/mcp`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
  const old = await authorize("openid offline_access");
  expect(old.refresh_token).toBeTruthy();
  expect((await call(old.access_token, "board_get")).status()).toBe(403);

  const updated = await stack.firstAdmin.post("/api/auth/oauth2/update-client", {
    data: {
      client_id: client.client_id,
      update: { scope: `${client.scope} board:read board:write files:read` },
    },
  });
  expect(updated.ok(), await updated.text()).toBe(true);
  const elevated = await exchange({
    grant_type: "refresh_token",
    refresh_token: old.refresh_token!,
    scope: "openid board:read",
  });
  expect(elevated.status(), await elevated.text()).toBe(400);
  expect(await elevated.json()).toMatchObject({ error: "invalid_scope" });
  const refreshed = await exchange({
    grant_type: "refresh_token",
    refresh_token: old.refresh_token!,
  });
  expect(refreshed.ok(), await refreshed.text()).toBe(true);
  expect((await call((await refreshed.json()).access_token, "board_get")).status()).toBe(403);

  const reader = await authorize("openid board:read");
  const read = await call(reader.access_token, "board_get");
  expect(read.status(), await read.text()).toBe(200);
  const denied = await call(reader.access_token, "board_add_task", { title: "Out of scope" });
  expect(denied.status()).toBe(403);
  expect(denied.headers()["www-authenticate"]).toContain('scope="board:write"');
  expect((await call(reader.access_token, "files_list")).status()).toBe(403);

  const writer = await authorize("openid board:read board:write");
  const write = await call(writer.access_token, "board_add_task", {
    title: "Authorized through MCP",
  });
  expect(write.status(), await write.text()).toBe(200);
  expect(await write.json()).toMatchObject({
    result: { content: [{ text: expect.stringContaining("Authorized through MCP") }] },
  });
  expect((await call(old.access_token, "board_get")).status()).toBe(403);

  const fileReader = await authorize("openid files:read");
  expect((await call(fileReader.access_token, "board_get")).status()).toBe(403);
  const files = await call(fileReader.access_token, "files_list");
  expect(files.status(), await files.text()).toBe(200);
  expect(await files.json()).toMatchObject({
    result: { isError: true, content: [{ text: "File storage is not configured." }] },
  });
});

test("CLI device authorization issues a Bearer session token and revokes it on sign-out", async ({
  request,
}) => {
  const start = await request.post(`${stack.origin}/api/auth/device/code`, {
    data: { client_id: "kipivo-cli", scope: "openid profile email" },
  });
  expect(start.status(), await start.text()).toBe(200);
  const { device_code: deviceCode, user_code: userCode } = (await start.json()) as {
    device_code: string;
    user_code: string;
  };
  expect(deviceCode).toBeTruthy();
  expect(userCode).toBeTruthy();

  const verify = await stack.firstAdmin.get(
    `/api/auth/device?user_code=${encodeURIComponent(userCode)}`,
  );
  expect(verify.status(), await verify.text()).toBe(200);
  expect(await verify.json()).toMatchObject({ user_code: userCode, status: "pending" });

  const approve = await stack.firstAdmin.post("/api/auth/device/approve", {
    data: { userCode },
  });
  expect(approve.status(), await approve.text()).toBe(200);

  const tokenRes = await request.post(`${stack.origin}/api/auth/device/token`, {
    data: {
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
      device_code: deviceCode,
      client_id: "kipivo-cli",
    },
  });
  expect(tokenRes.status(), await tokenRes.text()).toBe(200);
  const { access_token: accessToken } = (await tokenRes.json()) as { access_token: string };
  expect(accessToken).toBeTruthy();

  const bearer = { Authorization: `Bearer ${accessToken}` };
  const sessionRes = await request.get(`${stack.origin}/api/auth/get-session`, { headers: bearer });
  expect(sessionRes.status(), await sessionRes.text()).toBe(200);
  expect(await sessionRes.json()).toMatchObject({ user: { id: expect.any(String) } });

  const signOut = await request.post(`${stack.origin}/api/auth/sign-out`, {
    headers: bearer,
    data: {},
  });
  expect(signOut.status(), await signOut.text()).toBe(200);
  expect(
    await (await request.get(`${stack.origin}/api/auth/get-session`, { headers: bearer })).json(),
  ).toBeNull();
});

test("organizations support invitation acceptance and isolate shared boards", async ({
  playwright,
  request,
}) => {
  const slug = `org-${randomUUID().slice(0, 8)}`;
  const created = await stack.firstAdmin.post("/api/auth/organization/create", {
    data: { name: "Integration Org", slug },
  });
  expect(created.status(), await created.text()).toBe(200);
  const org = (await created.json()) as { id: string; slug: string };
  expect(org.slug).toBe(slug);

  const memberEmail = `org-member-${randomUUID()}@example.com`;
  const memberPassword = "kipivo-test-password-123";
  const memberContext = await playwright.request.newContext({
    baseURL: stack.origin,
    extraHTTPHeaders: { Origin: stack.origin },
  });
  const boardPath = `/api/v1/orgs/${org.id}/board`;
  const watchPath = `${boardPath}/watch`;
  let otherOrgId: string | undefined;
  try {
    expect((await request.get(`${stack.origin}${boardPath}`)).status()).toBe(401);
    expect((await request.get(`${stack.origin}${watchPath}?revision=0`)).status()).toBe(401);
    expect(
      (
        await request.put(`${stack.origin}${boardPath}`, {
          headers: { Origin: stack.origin },
          data: { revision: 0, tasks: [] },
        })
      ).status(),
    ).toBe(401);
    const signUp = await memberContext.post("/api/auth/sign-up/email", {
      data: { name: "Org Member", email: memberEmail, password: memberPassword },
    });
    expect(signUp.status(), await signUp.text()).toBe(200);
    expect((await memberContext.get(boardPath)).status()).toBe(404);
    expect((await memberContext.get(`${watchPath}?revision=0`)).status()).toBe(404);
    expect(
      (await memberContext.put(boardPath, { data: { revision: 0, tasks: [] } })).status(),
    ).toBe(404);

    const invited = await stack.firstAdmin.post("/api/auth/organization/invite-member", {
      data: { email: memberEmail, role: "member", organizationId: org.id },
    });
    expect(invited.status(), await invited.text()).toBe(200);
    const invitation = (await invited.json()) as { id: string };

    const accept = await memberContext.post("/api/auth/organization/accept-invitation", {
      data: { invitationId: invitation.id },
    });
    expect(accept.status(), await accept.text()).toBe(200);

    const orgList = await memberContext.get("/api/auth/organization/list");
    expect(orgList.status(), await orgList.text()).toBe(200);
    expect(await orgList.json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: org.id, slug })]),
    );

    const other = await memberContext.post("/api/auth/organization/create", {
      data: { name: "Other Organization", slug: `org-${randomUUID().slice(0, 8)}` },
    });
    expect(other.ok(), await other.text()).toBe(true);
    const otherOrg = (await other.json()) as { id: string };
    otherOrgId = otherOrg.id;
    const otherPath = `/api/v1/orgs/${otherOrg.id}/board`;
    expect(
      (
        await memberContext.post("/api/auth/organization/set-active", {
          data: { organizationId: otherOrg.id },
        })
      ).status(),
    ).toBe(200);
    expect((await stack.firstAdmin.get(otherPath)).status()).toBe(404);
    expect((await stack.firstAdmin.get(`${otherPath}/watch?revision=0`)).status()).toBe(404);
    expect(
      (await stack.firstAdmin.put(otherPath, { data: { revision: 0, tasks: [] } })).status(),
    ).toBe(404);

    expect(await (await memberContext.get(boardPath)).json()).toEqual({ revision: 0, tasks: [] });
    const watchChange = { changed: true, retryAfterMs: expect.any(Number) };
    const emptyWatch = await memberContext.get(`${watchPath}?revision=1`);
    expect(emptyWatch.status()).toBe(200);
    expect(await emptyWatch.json()).toEqual(watchChange);
    const task = { id: "shared", title: "Shared task", note: "Team only", stage: "todo" };
    const [ownerWrite, memberWrite] = await Promise.all([
      stack.firstAdmin.put(boardPath, { data: { revision: 0, tasks: [task] } }),
      memberContext.put(boardPath, { data: { revision: 0, tasks: [task] } }),
    ]);
    expect([ownerWrite.status(), memberWrite.status()].sort()).toEqual([200, 409]);
    const changed = { ...task, stage: "done" };
    const saved = await memberContext.put(boardPath, { data: { revision: 1, tasks: [changed] } });
    expect(saved.ok(), await saved.text()).toBe(true);
    expect(await (await stack.firstAdmin.get(boardPath)).json()).toEqual({
      revision: 2,
      tasks: [changed],
    });
    expect(await (await memberContext.get(otherPath)).json()).toEqual({ revision: 0, tasks: [] });
    const watch = await memberContext.post("/rpc/orgs/board/watch", {
      data: { json: { orgId: org.id, revision: 1 } },
    });
    expect(watch.status()).toBe(200);
    expect(await watch.json()).toEqual({ json: watchChange });
    expect(
      (
        await stack.firstAdmin.put(boardPath, {
          headers: { Origin: "https://untrusted.example" },
          data: { revision: 2, tasks: [] },
        })
      ).status(),
    ).toBe(403);

    const removed = await stack.firstAdmin.post("/api/auth/organization/remove-member", {
      data: { organizationId: org.id, memberIdOrEmail: memberEmail },
    });
    expect(removed.ok(), await removed.text()).toBe(true);
    expect((await memberContext.get(boardPath)).status()).toBe(404);
    expect((await memberContext.get(`${watchPath}?revision=1`)).status()).toBe(404);
    expect(
      (await memberContext.put(boardPath, { data: { revision: 2, tasks: [] } })).status(),
    ).toBe(404);
    expect(await (await stack.firstAdmin.get(boardPath)).json()).toEqual({
      revision: 2,
      tasks: [changed],
    });
  } finally {
    if (otherOrgId) {
      await memberContext.post("/api/auth/organization/delete", {
        data: { organizationId: otherOrgId },
      });
    }
    await memberContext.dispose();
    const deleted = await stack.firstAdmin.post("/api/auth/organization/delete", {
      data: { organizationId: org.id },
    });
    expect(deleted.status(), await deleted.text()).toBe(200);
  }
  expect((await stack.firstAdmin.get(boardPath)).status()).toBe(404);
  const sql = postgres(stack.database.url, { max: 1 });
  try {
    expect(await sql`select org_id from org_board where org_id = ${org.id}`).toHaveLength(0);
  } finally {
    await sql.end();
  }
});
