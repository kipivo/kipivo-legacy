import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { authPreload, authSecret, registerAuthStack } from "../../fixtures/auth-stack";
import { availablePorts, healthy, launch, launchBuiltApi, repoRoot } from "../../fixtures/process";

const stack = registerAuthStack();

test("trusted Web subdomains share sessions from password and OAuth sign-in", async ({
  page,
  request,
}) => {
  const [webPort, upstreamPort] = await availablePorts(2);
  const primary = `http://kipivo.localhost:${webPort}`;
  const alternate = `http://www.kipivo.localhost:${webPort}`;
  const upstream = `http://127.0.0.1:${upstreamPort}`;
  const name = "Subdomain Account";
  const email = `subdomain-${randomUUID()}@example.com`;
  const password = randomUUID();
  const api = launchBuiltApi(
    upstreamPort,
    {
      DATABASE_URL: stack.database.url,
      AUTH_URL: primary,
      AUTH_SECRET: authSecret,
      AUTH_TRUSTED_ORIGINS: alternate,
      AUTH_COOKIE_DOMAIN: "kipivo.localhost",
      GOOGLE_CLIENT_ID: "test-google",
      GOOGLE_CLIENT_SECRET: "test-google-secret",
    },
    authPreload,
  );
  const web = launch([".output/server/index.mjs"], join(repoRoot, "apps/web"), {
    PORT: String(webPort),
    HOST: "127.0.0.1",
    API_ORIGIN: upstream,
  });
  try {
    await api.waitFor(async () => (await fetch(`${upstream}/readyz`)).ok);
    await web.waitFor(() => healthy(`http://127.0.0.1:${webPort}`));
    expect(
      (
        await request.post(`${upstream}/api/auth/sign-up/email`, {
          data: { name, email, password },
          headers: { Origin: primary },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await request.post(`${upstream}/api/auth/sign-in/email`, {
          data: { email, password },
          headers: { Origin: `http://unlisted.kipivo.localhost:${webPort}` },
        })
      ).status(),
    ).toBe(403);

    await page.goto(`${alternate}/sign-in`);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    const [login] = await Promise.all([
      page.waitForResponse(`${alternate}/api/auth/sign-in/email`),
      page.getByRole("button", { name: "Sign in", exact: true }).click(),
    ]);
    expect(login.status()).toBe(200);
    expect(await login.headerValue("set-cookie")).toMatch(
      /kipivo\.shared\.session_token=[^\r\n]*Domain=kipivo\.localhost/i,
    );
    await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();

    const update = await page.request.post(`${alternate}/rpc/accounts/me/settings/update`, {
      data: { json: { menuLabel: "email" } },
      headers: { Origin: alternate },
    });
    expect(update.status(), await update.text()).toBe(200);
    await page.goto(primary);
    const menu = page.getByRole("button", { name: "Account menu" });
    await expect(menu).toBeVisible();
    await menu.click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    const session = await page.request.post(`${alternate}/rpc/auth/session/get`, { data: {} });
    expect(await session.json()).toEqual({ json: null });

    await page.route("https://accounts.google.com/o/oauth2/v2/auth?**", async (route) => {
      const { searchParams } = new URL(route.request().url());
      const callback = new URL(searchParams.get("redirect_uri")!);
      expect(callback.href).toBe(`${primary}/api/auth/callback/google`);
      callback.searchParams.set("state", searchParams.get("state")!);
      callback.searchParams.set("code", "test-code");
      await route.fulfill({ status: 302, headers: { location: callback.href } });
    });
    await page.goto(`${alternate}/sign-in?next=/settings`);
    const [socialStart, callback] = await Promise.all([
      page.waitForResponse(`${alternate}/api/auth/sign-in/social`),
      page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.origin === primary && url.pathname === "/api/auth/callback/google";
      }),
      page.getByRole("button", { name: "Continue with Google" }).click(),
    ]);
    expect(socialStart.ok()).toBe(true);
    expect(await callback.headerValue("set-cookie")).toMatch(
      /kipivo\.shared\.session_token=[^\r\n]*Domain=kipivo\.localhost/i,
    );
    await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();

    const readSession = (host: string) =>
      page.request.post(`${host}/rpc/auth/session/get`, { data: {} });
    const primarySession = await readSession(primary);
    const alternateSession = await readSession(alternate);
    expect(primarySession.ok()).toBe(true);
    expect(alternateSession.ok()).toBe(true);
    const signedIn = await primarySession.json();
    expect(signedIn).toMatchObject({
      json: {
        user: { email: "google-oauth@example.com" },
        session: { id: expect.any(String) },
      },
    });
    expect(await alternateSession.json()).toEqual(signedIn);
  } finally {
    await web.stop();
    await api.stop();
  }
});
