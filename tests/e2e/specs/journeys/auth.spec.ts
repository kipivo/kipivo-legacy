import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import postgres from "postgres";
import {
  authPreload,
  authSecret,
  githubWebhookSecret,
  nativeProof,
  registerAuthStack,
} from "../../fixtures/auth-stack";
import { availablePorts, healthy, launch, launchBuiltApi, repoRoot } from "../../fixtures/process";

const stack = registerAuthStack();

test("production analytics stays in the signed-out homepage document", async ({ page }) => {
  const cloudflare = Boolean(process.env.VITE_CLOUDFLARE_ANALYTICS_TOKEN?.trim());
  const umami = Boolean(process.env.VITE_UMAMI_WEBSITE_ID?.trim());
  const analytics =
    /https:\/\/(?:static\.cloudflareinsights\.com|cloudflareinsights\.com|cloud\.umami\.is|gateway\.umami\.is)\//;
  const hosts = new Set<string>();
  await page.route(analytics, async (route) => {
    const { hostname } = new URL(route.request().url());
    hosts.add(hostname);
    const body =
      hostname === "static.cloudflareinsights.com"
        ? 'fetch("https://cloudflareinsights.com/cdn-cgi/rum", {method: "POST"});'
        : hostname === "cloud.umami.is"
          ? 'window.umami = {track: (pageview) => fetch("https://gateway.umami.is/api/send", {method: "POST", body: JSON.stringify(pageview({}))})};'
          : "";
    await route.fulfill({
      body,
      contentType: "text/javascript",
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  });
  await page.clock.install();

  async function expectGuestAnalytics(policy: string) {
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    await page.clock.runFor(2_500);
    expect(policy.includes("static.cloudflareinsights.com")).toBe(cloudflare);
    expect(policy.includes("cloud.umami.is")).toBe(umami);
    const expected = [
      ...(cloudflare ? ["cloudflareinsights.com", "static.cloudflareinsights.com"] : []),
      ...(umami ? ["cloud.umami.is", "gateway.umami.is"] : []),
    ];
    await expect.poll(() => [...hosts].sort()).toEqual(expected.sort());
  }

  for (const { label, path } of [
    { label: "Sign in", path: "/sign-in" },
    { label: "Sign in to workbench", path: "/sign-in" },
    { label: "Workbench", path: "/workbench" },
  ]) {
    const home = await page.goto(`${stack.origin}/`);
    await expectGuestAnalytics(home?.headers()["content-security-policy"] ?? "");
    hosts.clear();
    const navigation = page.waitForResponse(
      (response) =>
        response.request().isNavigationRequest() && new URL(response.url()).pathname === path,
    );
    await page.getByRole("link", { name: label, exact: true }).click();
    const response = await navigation;
    expect(response.headers()["content-security-policy"]).not.toMatch(/cloudflareinsights|umami/);
    await page.clock.runFor(2_500);
    expect([...hosts]).toEqual([]);
  }

  const homepage = page.waitForResponse(
    (response) =>
      response.request().isNavigationRequest() && new URL(response.url()).pathname === "/",
  );
  await expect(page).toHaveURL(
    (url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/workbench",
  );
  await page.getByRole("link", { name: "Kipivo", exact: true }).click();
  await expectGuestAnalytics((await homepage).headers()["content-security-policy"] ?? "");
  hosts.clear();

  const authorization = await page.goto(`${stack.origin}/oauth/consent`);
  expect(authorization?.headers()["content-security-policy"]).not.toMatch(
    /cloudflareinsights|umami/,
  );
  await page.clock.runFor(2_500);
  expect([...hosts]).toEqual([]);

  const { cookies } = await stack.firstAdmin.storageState();
  await page.context().addCookies(cookies);
  await page.goto(`${stack.origin}/`);
  await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();
  await page.clock.runFor(2_500);
  expect([...hosts]).toEqual([]);
});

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

test("administration can retry an unavailable account without exposing its links", async ({
  page,
}) => {
  await page.context().addCookies((await stack.firstAdmin.storageState()).cookies);
  await page.route("**/rpc/auth/session/get", (route) => route.abort(), { times: 1 });
  await page.goto(`${stack.origin}/admin`);
  await expect(page.getByRole("alert")).toHaveText("Unable to load your account.");
  await expect(page.getByRole("link", { name: "Manage accounts" })).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("link", { name: "Manage accounts" })).toBeVisible();
  await expect(page).toHaveURL(`${stack.origin}/admin`);
  const nav = page.getByRole("navigation", { name: "Workspace" });
  await expect(nav.getByRole("link", { name: "Administration" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.getByRole("link", { name: "Local runs" })).toHaveCount(0);
  await page.getByRole("link", { name: "Manage accounts" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Accounts", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.getByRole("link", { name: "Administration" })).not.toHaveAttribute(
    "aria-current",
  );
  await nav.getByRole("link", { name: "Settings" }).click();
  await expect(nav.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
});

test("the browser resolves guest and signed-in sessions without a separate account request", async ({
  page,
}) => {
  const accountRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/rpc/accounts/me/get")
      accountRequests.push(request.url());
  });
  const [sessionResponse] = await Promise.all([
    page.waitForResponse("**/rpc/auth/session/get"),
    page.goto(`${stack.origin}/sign-in`),
  ]);
  expect(sessionResponse.status()).toBe(200);
  expect(await sessionResponse.json()).toEqual({ json: null });
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();

  await page.context().addCookies((await stack.firstAdmin.storageState()).cookies);
  let signedInAccount: unknown;
  await page.route(
    "**/rpc/auth/session/get",
    async (route) => {
      // Capture the body before the response triggers document navigation to the signed-in home.
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      signedInAccount = await response.json();
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await page.reload();
  await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();
  expect(signedInAccount).toMatchObject({
    json: { account: { role: "admin", permissions: expect.arrayContaining(["accounts.read"]) } },
  });
  expect(accountRequests).toEqual([]);

  await page.route(
    "**/rpc/auth/session/get",
    async (route) => {
      const response = await route.fetch();
      const {
        json: { user, session },
      } = await response.json();
      await route.fulfill({ response, json: { json: { user, session } } });
    },
    { times: 1 },
  );
  await page.goto(`${stack.origin}/admin`);
  await expect(page.getByRole("alert")).toHaveText("Unable to load your account.");
  expect(accountRequests).toEqual([]);
});

test("account management recovers from sign-in and permission changes in the browser", async ({
  page,
  request: backupAdmin,
  playwright,
}) => {
  const headers = { Origin: stack.origin };
  const adminUrl = `${stack.origin}/admin/accounts`;
  const email = `browser-${randomUUID()}@example.com`;
  const name = "Browser Administrator";
  const targetName = "Browser Member";
  const password = "kipivo-test-password-123";
  const target = await playwright.request.newContext();

  async function register(request: APIRequestContext, name: string) {
    const email = `seed-${randomUUID()}@example.com`;
    const response = await request.post(`${stack.origin}/api/auth/sign-up/email`, {
      headers: { ...headers, "X-Forwarded-For": "198.51.100.20" },
      data: { name, email, password },
    });
    expect(response.status(), await response.text()).toBe(200);
    const { user } = (await response.json()) as { user: { id: string } };
    return { id: user.id, email };
  }

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    const landingUrl = `${stack.origin}/admin`;
    await page.goto(landingUrl);
    await expect(page).toHaveURL(
      (url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/admin",
    );
    await page.getByRole("link", { name: "Create an account" }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname === "/sign-up" && url.searchParams.get("next") === "/admin",
    );
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page).toHaveURL(landingUrl);
    await expect(
      page.getByRole("heading", { name: "Administrator access required" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Manage accounts" })).toHaveCount(0);
    await page.goto(adminUrl);
    await expect(
      page.getByRole("heading", { name: "Administrator access required" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("menu").getByText("Member", { exact: true })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Administration" })).toHaveCount(0);

    const me = await page.request.get(`${stack.origin}/api/v1/accounts/me`);
    expect(me.status()).toBe(200);
    const { id } = (await me.json()) as { id: string };
    await stack.assignAdminRole(id);
    const backup = await register(backupAdmin, "Backup Administrator");
    await stack.assignAdminRole(backup.id);
    const targetAccount = await register(target, targetName);

    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Personal settings" });
    await settings.getByRole("tab", { name: "Preferences" }).click();
    const menuLabel = settings.getByRole("combobox", { name: "Show in account menu" });
    await expect(menuLabel).toHaveJSProperty("tagName", "BUTTON");
    await menuLabel.click();
    const options = page.getByRole("listbox");
    await expect(options).toBeVisible();
    await expect(async () => {
      const trigger = await menuLabel.boundingBox();
      const list = await options.boundingBox();
      expect(list!.y).toBeGreaterThanOrEqual(trigger!.y + trigger!.height);
    }).toPass();
    await options.getByRole("option", { name: "Email address" }).click();
    await settings.getByRole("button", { name: "Save preferences" }).click();
    await expect(settings.getByRole("status")).toHaveText("Changes saved.");
    await page.goto(`${stack.origin}/settings`);
    await page.reload();
    await page.getByRole("tab", { name: "Preferences" }).click();
    await expect(page.getByRole("combobox", { name: "Show in account menu" })).toHaveText(
      "Email address",
    );
    await page.getByRole("link", { name: "Open configuration" }).click();
    await expect(page).toHaveURL(`${stack.origin}/admin/config`);
    await expect(page.getByLabel("Accounts per page")).toHaveValue("25");
    const directoryForm = page
      .locator("form")
      .filter({ has: page.getByLabel("Accounts per page") });
    await directoryForm.getByRole("button", { name: "Save changes" }).click();
    await expect(directoryForm.getByRole("status")).toHaveText("Changes saved.");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(`${stack.origin}/`);
    await page.getByRole("link", { name: "Sign in", exact: true }).click();
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.route(
      "**/api/auth/sign-in/email",
      async (route) => {
        const response = await route.fetch({
          headers: {
            ...route.request().headers(),
            origin: stack.origin.replace("127.0.0.1", "localhost"),
            "x-forwarded-for": "198.51.100.74",
          },
        });
        expect(response.status()).toBe(403);
        await route.fulfill({ response });
      },
      { times: 1 },
    );
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "This request was blocked. Check the Kipivo web address and try again.",
    );
    await page.getByLabel("Password", { exact: true }).fill("wrong-password-123");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("The email or password is incorrect.");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(`${stack.origin}/`);
    await page.getByRole("button", { name: "Account menu" }).click();
    const userMenu = page.getByRole("menu");
    for (const label of ["Workbench", "Settings", "Administration", "Sign out"]) {
      await expect(
        userMenu
          .getByRole("menuitem", { name: label, exact: true })
          .locator('svg[aria-hidden="true"]'),
      ).toBeVisible();
    }
    await page.getByRole("menuitem", { name: "Administration" }).click();
    await expect(page).toHaveURL(landingUrl);
    await expect(page.getByRole("heading", { name: "Administration", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open configuration" })).toBeVisible();
    await page.getByRole("link", { name: "View audit log" }).click();
    await expect(page).toHaveURL(`${stack.origin}/admin/audit`);
    await page.getByLabel("Operation").selectOption("settings.directory_saved");
    const auditEntries = page.getByRole("list", { name: "Audit entries" });
    await expect(auditEntries.getByText("25 accounts per page")).toBeVisible();
    await expect(auditEntries.getByText("Directory settings saved")).toBeVisible();
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "Administration" })
      .click();
    await page.getByRole("link", { name: "Manage accounts" }).click();
    await expect(page).toHaveURL(adminUrl);
    await expect(page.getByRole("heading", { name: "Accounts" })).toBeVisible();
    const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(breadcrumb.getByRole("link", { name: "Administration" })).toHaveAttribute(
      "href",
      "/admin",
    );
    await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText("Accounts");

    const ownRow = page.getByRole("listitem").filter({ hasText: email });
    await expect(ownRow.getByText("You", { exact: true })).toBeVisible();
    await expect(ownRow.getByRole("button", { name: /Change role/ })).toHaveCount(0);
    const details = page.getByRole("dialog", { name: "Account details" });
    await ownRow.getByRole("button", { name: `View account ${name}` }).click();
    await expect(details.getByText("Active sessions")).toBeVisible();
    await expect(details.getByRole("button", { name: "Sign out all devices" })).toHaveCount(0);
    await details.getByRole("button", { name: "Close", exact: true }).click();
    const targetRow = page.getByRole("listitem").filter({ hasText: targetName });
    const search = page.getByLabel("Search by name or email");
    await search.fill("no-such-account@example.invalid");
    await search.press("Enter");
    await expect(page.getByText("No accounts match your search.")).toBeVisible();
    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(ownRow).toBeVisible();
    await search.fill(targetName.toLowerCase());
    const roleFilter = page.getByLabel("Filter by role");
    await roleFilter.selectOption("admin");
    await page.getByLabel("Email verification").selectOption("unverified");
    await search.press("Enter");
    await expect(page.getByText("No accounts match your search.")).toBeVisible();
    await roleFilter.selectOption("member");
    await search.press("Enter");
    await expect(targetRow).toBeVisible();
    await expect(ownRow).toHaveCount(0);
    await targetRow.getByRole("button", { name: `View account ${targetName}` }).click();
    await expect(details.getByText(targetAccount.email, { exact: true })).toBeVisible();
    await expect(details.getByText("Unverified", { exact: true })).toBeVisible();
    await expect(details.getByText("Password", { exact: true })).toBeVisible();
    const signOut = details.getByRole("button", { name: "Sign out all devices" });
    await signOut.click();
    await details.getByRole("button", { name: "Cancel", exact: true }).click();
    expect((await target.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(200);
    await signOut.click();
    await details.getByRole("button", { name: "Confirm sign-out" }).click();
    await expect(details.getByText("Signed out 1 session.", { exact: true })).toBeVisible();
    await expect(signOut).toBeDisabled();
    expect((await target.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(401);
    await details.getByRole("button", { name: "Close", exact: true }).click();
    const signInAgain = await target.post(`${stack.origin}/api/auth/sign-in/email`, {
      headers: { ...headers, "X-Forwarded-For": "198.51.100.21" },
      data: { email: targetAccount.email, password },
    });
    expect(signInAgain.status(), await signInAgain.text()).toBe(200);
    await roleFilter.selectOption("");
    await search.press("Enter");
    const edit = targetRow.getByRole("button", { name: `Change role for ${targetName}` });
    await edit.click();
    const dialog = page.getByRole("dialog", { name: "Change account role" });
    await expect(dialog.getByText("Permissions added")).toBeVisible();
    await expect(dialog.getByText("Change account roles")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(targetRow.getByText("Member", { exact: true })).toBeVisible();
    await edit.click();
    await dialog.getByRole("button", { name: "Make administrator" }).click();
    await expect(targetRow.getByText("Administrator", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: `${targetName} is now an administrator.` }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await edit.click();
    expect(
      (
        await page.request.post(`${stack.origin}/api/auth/sign-out`, { headers, data: {} })
      ).status(),
    ).toBe(200);
    await dialog.getByRole("button", { name: "Make member" }).click();
    await expect(page).toHaveURL(/\/sign-in\?next=/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(adminUrl);
    await expect(targetRow.getByText("Administrator", { exact: true })).toBeVisible();

    await edit.click();
    await expect(dialog.getByText("Permissions removed")).toBeVisible();
    const demotion = await backupAdmin.put(`${stack.origin}/api/v1/admin/accounts/${id}/role`, {
      headers,
      data: { role: "member" },
    });
    expect(demotion.status(), await demotion.text()).toBe(200);
    await dialog.getByRole("button", { name: "Make member" }).click();
    await expect(page.getByRole("alert")).toContainText("Your permissions changed.");
    await expect(page.getByRole("list", { name: "Accounts" })).toHaveCount(0);
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("menuitem", { name: "Administration" })).toHaveCount(0);
    expect(await (await target.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject({
      role: "admin",
    });
  } finally {
    await target.dispose();
  }
});

test("native authorization requires Web consent and exchanges a client-bound proof once", async ({
  page,
  request,
}) => {
  const { verifier, challenge } = nativeProof();
  const flow = {
    client_id: "expo",
    state: randomUUID(),
    code_challenge: challenge,
    code_challenge_method: "S256",
  };
  const email = `mobile-${randomUUID()}@example.com`;
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.73" });
  await page.goto(`${stack.origin}/authorize?${new URLSearchParams(flow)}`);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Mobile tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  const authorize = page.waitForResponse((response) =>
    response.url().endsWith("/api/auth/native/authorize"),
  );
  await page.getByRole("button", { name: "Authorize app" }).click();
  const response = await authorize;
  expect(response.status(), await response.text()).toBe(200);
  const callback = new URL((await response.json()).callback);
  expect(`${callback.protocol}//${callback.host}${callback.pathname}`).toBe(
    "kipivo://auth/callback",
  );
  expect([...callback.searchParams.keys()].sort()).toEqual(["code", "state"]);
  expect(callback.searchParams.get("state")).toBe(flow.state);
  const exchange = (data: Record<string, string>, headers?: Record<string, string>) =>
    request.post(`${stack.origin}/api/auth/native/exchange`, { data, headers });
  const body = {
    client_id: "expo",
    code: callback.searchParams.get("code")!,
    code_verifier: verifier,
  };
  expect((await exchange(body, { Origin: stack.origin })).status()).toBe(403);
  expect((await exchange({ ...body, client_id: "desktop" })).status()).toBe(400);
  expect((await exchange({ ...body, code_verifier: nativeProof().verifier })).status()).toBe(400);
  const results = await Promise.all([exchange(body), exchange(body)]);
  expect(results.map((r) => r.status()).sort()).toEqual([200, 400]);
  expect(await (await request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject({
    email,
  });
  expect(
    (
      await request.post(`${stack.origin}/api/auth/sign-out`, {
        data: {},
        headers: { Origin: stack.origin },
      })
    ).status(),
  ).toBe(200);
  expect((await request.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(401);
  expect((await page.request.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(200);
});

test("personal settings update the profile, password, and active devices in place", async ({
  page,
  playwright,
}) => {
  const credentials = {
    name: "Settings Test",
    email: `settings-${randomUUID()}@example.com`,
    password: randomUUID(),
  };
  const newPassword = randomUUID();
  const otherDevice = await playwright.request.newContext({
    baseURL: stack.origin,
    extraHTTPHeaders: { Origin: stack.origin, "X-Forwarded-For": "198.51.100.60" },
    userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0",
  });
  try {
    const register = await page.request.post(`${stack.origin}/api/auth/sign-up/email`, {
      data: credentials,
      headers: { Origin: stack.origin, "X-Forwarded-For": "198.51.100.61" },
    });
    expect(register.status()).toBe(200);
    expect(
      (await otherDevice.post("/api/auth/sign-in/email", { data: credentials })).status(),
    ).toBe(200);

    await page.setViewportSize({ width: 360, height: 760 });
    await page.goto(`${stack.origin}/workbench`);
    const accountMenu = page.getByRole("button", { name: "Account menu" });
    await accountMenu.click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Personal settings" });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(`${stack.origin}/workbench`);
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );

    await dialog.getByLabel("Display name").fill("Updated Settings Profile");
    await dialog.getByRole("tab", { name: "Preferences" }).click();
    await expect(dialog.getByRole("radio", { name: "System" })).toBeVisible();
    await dialog.getByRole("tab", { name: "Profile" }).click();
    await expect(dialog.getByLabel("Display name")).toHaveValue("Updated Settings Profile");
    await dialog.getByRole("button", { name: "Save profile" }).click();
    await expect(dialog.getByText("Updated Settings Profile")).toBeVisible();

    await dialog.getByRole("tab", { name: "Security" }).click();
    await expect(dialog.getByRole("list", { name: "Linked sign-in methods" })).toHaveText(
      "Password",
    );
    const keys = dialog.getByRole("region", { name: "API keys" });
    await keys.getByLabel("Key name").fill("Settings integration");
    await keys.getByRole("button", { name: "Create API key" }).click();
    await expect(keys.getByLabel("New API key")).toHaveText(/^kp_[A-Za-z0-9_-]{43}$/);
    await keys.getByRole("button", { name: "Done" }).click();
    await expect(keys.getByLabel("New API key")).toHaveCount(0);
    await keys.getByRole("button", { name: "Revoke Settings integration" }).click();
    await keys.getByRole("button", { name: "Confirm revoke" }).click();
    await expect(keys.getByText("Settings integration", { exact: true })).toHaveCount(0);
    const passwordForm = dialog
      .locator("form")
      .filter({ has: page.getByRole("heading", { name: "Change password", exact: true }) });
    await passwordForm.getByLabel("Current password", { exact: true }).fill(credentials.password);
    await passwordForm.getByLabel("New password", { exact: true }).fill(newPassword);
    await passwordForm.getByLabel("Confirm new password", { exact: true }).fill(newPassword);
    await passwordForm.getByRole("button", { name: "Update password" }).click();
    await expect(passwordForm.getByRole("status")).toHaveText("Password updated.");
    expect(
      (
        await otherDevice.post("/api/auth/sign-in/email", {
          data: { ...credentials, password: newPassword },
        })
      ).status(),
    ).toBe(200);

    await dialog.getByRole("tab", { name: "Devices" }).click();
    await expect(dialog.getByText("This device")).toBeVisible();
    await dialog.getByRole("button", { name: "Sign out Firefox · Linux" }).first().click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog.getByRole("button", { name: "Sign out Firefox · Linux" })).toHaveCount(2);
    await dialog.getByRole("button", { name: "Sign out Firefox · Linux" }).first().click();
    await dialog.getByRole("button", { name: "Confirm sign out" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Device signed out.");
    await expect(dialog.getByRole("button", { name: "Sign out Firefox · Linux" })).toHaveCount(1);
    expect((await otherDevice.get("/api/v1/accounts/me")).status()).toBe(401);
    await dialog.getByRole("button", { name: "Sign out all other devices" }).click();
    await dialog.getByRole("button", { name: "Confirm sign out" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Other devices signed out.");
    await expect(dialog.getByRole("listitem")).toHaveCount(1);
    expect((await page.request.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(200);

    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(accountMenu).toBeFocused();
  } finally {
    await otherDevice.dispose();
  }
});

test("devices stay visible after the recent-login window and revocation requires signing in again", async ({
  page,
  request,
}) => {
  const origin = stack.origin;
  const credentials = {
    email: `devices-${randomUUID()}@example.test`,
    name: "Device owner",
    password: randomUUID(),
  };
  const headers = { Origin: origin, "X-Forwarded-For": "198.51.100.119" };
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": headers["X-Forwarded-For"] });
  const listUrl = `${origin}/api/auth/devices`;
  const revokeUrl = `${listUrl}/revoke`;
  expect((await page.request.get(listUrl)).status()).toBe(401);
  expect(
    (
      await page.request.post(`${origin}/api/auth/sign-up/email`, { headers, data: credentials })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.post(`${origin}/api/auth/sign-in/email`, { headers, data: credentials })
    ).status(),
  ).toBe(200);

  const readDevices = await page.request.get(listUrl);
  expect(readDevices.status()).toBe(200);
  const devices = await readDevices.json();
  expect(devices).toHaveLength(2);
  for (const device of devices)
    expect(Object.keys(device).sort()).toEqual(["expiresAt", "id", "userAgent"]);
  const [{ id: currentSessionId }, { id: otherId }] = devices;
  const revoke = (body: object) =>
    page.request.post(revokeUrl, { headers, data: { currentSessionId, ...body } });
  expect(
    (await page.request.post(revokeUrl, { data: { type: "other", currentSessionId } })).status(),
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
    const response = await page.request.post(`${origin}/api/auth${path}`, { headers, data });
    expect(response.status()).toBe(403);
    expect(await response.json()).toMatchObject({ code: "SESSION_NOT_FRESH" });
  }

  await page.goto(`${origin}/settings`);
  await page.getByRole("tab", { name: "Devices" }).click();
  const list = page.getByRole("list", { name: "Signed-in devices" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByText("This device")).toBeVisible();
  await list.getByRole("button", { name: /^Sign out/ }).click();
  await page.getByRole("button", { name: "Confirm sign out" }).click();
  await expect(page.getByText("Sign in again before signing out other devices.")).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  expect((await request.get(listUrl)).status()).toBe(200);
  await page.getByRole("button", { name: "Sign out and sign in again" }).click();
  await expect(page).toHaveURL(`${origin}/sign-in?next=/settings`);
  await page.getByLabel("Email", { exact: true }).fill(credentials.email);
  await page.getByLabel("Password", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(`${origin}/settings`);
  await page.getByRole("tab", { name: "Devices" }).click();
  await page.getByRole("button", { name: "Sign out all other devices" }).click();
  await page.getByRole("button", { name: "Confirm sign out" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect((await request.get(listUrl)).status()).toBe(401);
});

test("email code, sign-in link, and password recovery work through their Web pages", async ({
  page,
  request,
}) => {
  const path = "/api/v1/admin/settings/email";
  const key = randomUUID();
  expect(await (await stack.firstAdmin.get(path)).json()).toEqual({
    enabled: false,
    from: null,
    hasApiKey: false,
  });
  expect(
    (
      await stack.firstAdmin.put(path, { data: { enabled: true, from: "accounts@example.com" } })
    ).status(),
  ).toBe(400);
  // Manage delivery through the same form an administrator would use; no API restart.
  await page.context().addCookies((await stack.firstAdmin.storageState()).cookies);
  await page.goto(`${stack.origin}/admin/config`);
  const mailForm = page
    .locator("form")
    .filter({ has: page.getByRole("heading", { name: "Email delivery" }) });
  await mailForm.getByLabel("Sender email").fill("accounts@example.com");
  await mailForm.getByLabel("Resend API key").fill(key);
  await mailForm.getByLabel("Enable email delivery").check();
  await mailForm.getByRole("button", { name: "Save changes" }).click();
  await expect(mailForm.getByRole("status")).toHaveText("Changes saved.");
  await expect(mailForm.getByLabel("Resend API key")).toHaveValue("");
  expect(await (await stack.firstAdmin.get(path)).json()).toEqual({
    enabled: true,
    from: "accounts@example.com",
    hasApiKey: true,
  });
  const sql = postgres(stack.database.url, { max: 1 });
  try {
    const [row] = await sql`select value from config_app where key='email_delivery'`;
    expect(row?.value.sealedKey).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain(key);
  } finally {
    await sql.end();
  }
  await page.context().clearCookies();
  const methods = await request.get(`${stack.origin}/api/auth/email-methods`);
  expect(await methods.json()).toEqual({ enabled: true });
  const email = `flows-${randomUUID()}@example.com`;
  const headers = { Origin: stack.origin, "X-Forwarded-For": "198.51.100.86" };
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.87" });
  const signUp = await request.post(`${stack.origin}/api/auth/sign-up/email`, {
    headers,
    data: { email, name: "Mail tester", password: randomUUID() },
  });
  expect(signUp.status(), await signUp.text()).toBe(200);
  const { user: mailAccount } = (await signUp.json()) as { user: { id: string } };
  async function readMessage(subject: string, previousLink?: string) {
    const latest = async () =>
      JSON.parse(await readFile(join(stack.inbox, "last.json"), "utf8")) as {
        to: string;
        text: string;
        subject: string;
      };
    await expect
      .poll(async () => {
        try {
          const m = await latest();
          return (
            m.to === email &&
            m.subject === subject &&
            (!previousLink || !m.text.includes(previousLink))
          );
        } catch {
          return false;
        }
      })
      .toBe(true);
    return (await latest()).text;
  }
  const linkPath = `/api/v1/admin/accounts/${mailAccount.id}/sign-in-links`;
  expect((await request.post(`${stack.origin}${linkPath}`, { headers })).status()).toBe(403);
  expect(
    (
      await stack.firstAdmin.post(linkPath, { headers: { Origin: "https://other.example" } })
    ).status(),
  ).toBe(403);
  await page.context().addCookies((await stack.firstAdmin.storageState()).cookies);
  await page.goto(`${stack.origin}/admin/accounts`);
  await page.getByLabel("Search by name or email").fill(email);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "View account Mail tester", exact: true }).click();
  const accountDetails = page.getByRole("dialog", { name: "Account details" });
  await accountDetails.getByRole("button", { name: "Send sign-in link" }).click();
  await expect(
    accountDetails.getByText(`Send a one-time link to ${email}.`, { exact: false }),
  ).toBeVisible();
  await expect(accountDetails.getByText(/clear the account’s existing password/)).toBeVisible();
  await accountDetails.getByRole("button", { name: "Confirm send" }).click();
  await expect(accountDetails.getByRole("status")).toHaveText("Sign-in link queued for delivery.");
  expect((await stack.firstAdmin.post(linkPath)).status()).toBe(429);

  const audit = await stack.firstAdmin.get("/api/v1/admin/audit-logs", {
    params: { action: "account.sign_in_link_requested" },
  });
  expect(await audit.json()).toMatchObject({
    items: [
      {
        actorName: "First Administrator",
        targetName: "Mail tester",
        event: { action: "account.sign_in_link_requested", targetId: mailAccount.id },
      },
    ],
    nextCursor: null,
  });
  const adminLink = (await readMessage("Sign in to Kipivo")).split("\n")[1]!;
  await page.context().clearCookies();
  await page.goto(adminLink);
  await expect(page).toHaveURL(`${stack.origin}/`);
  expect(await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject(
    {
      id: mailAccount.id,
    },
  );
  await page.context().clearCookies();
  await page.goto(adminLink);
  await expect(page).toHaveURL(/\/magic-link\?error=/);
  expect((await page.request.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(401);

  await page.goto(`${stack.origin}/sign-in?next=/settings`);
  await page.getByRole("link", { name: "Sign in with an email code" }).click();
  await expect(page.getByRole("heading", { name: "Sign in with a code" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Send sign-in code" }).click();
  const otp = (await readMessage("Your Kipivo sign-in code")).match(/\b\d{6}\b/)![0];
  await page.getByLabel("Sign-in code", { exact: true }).fill(otp);
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page).toHaveURL(`${stack.origin}/settings`);
  await page.context().clearCookies();
  await page.goto(`${stack.origin}/magic-link?next=/settings`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  const magic = (await readMessage("Sign in to Kipivo")).split("\n")[1]!;
  await page.goto(magic);
  await expect(page).toHaveURL(`${stack.origin}/settings`);

  await page.context().clearCookies();
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.88" });
  await page.goto(`${stack.origin}/sign-in?next=/settings`);
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(
    (url) => url.pathname === "/forgot-password" && url.searchParams.get("next") === "/settings",
  );
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文", exact: true }).click();
  await expect(page.getByLabel("邮箱", { exact: true })).toHaveValue(email);
  await page.getByRole("button", { name: "发送登录链接" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `如果 ${email} 已关联账号，请在收件箱中查收登录链接。`,
  );
  const recoveryLink = (await readMessage("Sign in to Kipivo", magic)).split("\n")[1]!;
  await page.goto(recoveryLink);
  await expect(page).toHaveURL(`${stack.origin}/settings`);
  expect(await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject(
    {
      id: mailAccount.id,
    },
  );
  const beforeReset = (await page.context().cookies())
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  await page.goto(recoveryLink);
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/forgot-password" &&
      url.searchParams.get("next") === "/settings" &&
      url.searchParams.has("error"),
  );
  await expect(page.getByRole("alert")).toHaveText("此登录链接无效或已过期，请重新申请。");
  await page.getByRole("combobox", { name: "语言" }).click();
  await page.getByRole("option", { name: "English", exact: true }).click();

  await page.goto(`${stack.origin}/forgot-password`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文", exact: true }).click();
  await expect(page).toHaveTitle("忘记密码？ | Kipivo");
  await expect(page.getByLabel("邮箱", { exact: true })).toHaveValue(email);
  await page.getByRole("button", { name: "发送重设链接" }).click();
  const sent = page.getByRole("status");
  await expect(sent).toHaveText(`如果 ${email} 已关联账号，请在收件箱中查收链接。`);
  await page.getByRole("combobox", { name: "语言" }).click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(sent).toHaveText(`If an account exists for ${email}, check your inbox for a link.`);
  await expect(page.getByRole("button", { name: "Request another link" })).toBeVisible();
  const reset = (await readMessage("Reset your Kipivo password")).split("\n")[1]!;
  const newPassword = randomUUID();
  await page.goto(reset);
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  const mismatch = randomUUID();
  await page.getByLabel("Confirm new password").fill(mismatch);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByRole("alert")).toHaveText("The passwords do not match.");
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文", exact: true }).click();
  await expect(page).toHaveTitle("重设密码 | Kipivo");
  await expect(page.getByRole("alert")).toHaveText("两次输入的密码不一致。");
  await expect(page.getByLabel("新密码", { exact: true })).toHaveValue(newPassword);
  const confirm = page.getByLabel("确认新密码", { exact: true });
  await expect(confirm).toHaveValue(mismatch);
  await expect(page).toHaveURL(`${stack.origin}/reset-password`);
  await confirm.fill(newPassword);
  await page.getByRole("button", { name: "更新密码" }).click();
  await expect(page.getByRole("heading", { name: "密码已更新" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("请使用新密码登录。");
  await page.getByRole("combobox", { name: "语言" }).click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  expect(
    (
      await request.get(`${stack.origin}/api/v1/accounts/me`, { headers: { Cookie: beforeReset } })
    ).status(),
  ).toBe(401);
  expect(
    (
      await request.post(`${stack.origin}/api/auth/sign-in/email`, {
        headers,
        data: { email, password: newPassword },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.post(`${stack.origin}/api/auth/reset-password`, {
        headers,
        data: { token: new URL(reset).hash.slice(1), newPassword: randomUUID() },
      })
    ).ok(),
  ).toBe(false);
  expect((await request.get(`${stack.origin}${path}`)).status()).toBe(403);
  expect(
    (
      await request.put(`${stack.origin}${path}`, { headers, data: { from: null, enabled: false } })
    ).status(),
  ).toBe(403);
  const disabled = await stack.firstAdmin.put(path, {
    data: { from: "accounts@example.com", enabled: false },
  });
  expect(await disabled.json()).toMatchObject({ enabled: false, hasApiKey: true });
  expect(await (await request.get(`${stack.origin}/api/auth/email-methods`)).json()).toEqual({
    enabled: false,
  });
  await page.goto(`${stack.origin}/forgot-password`);
  await expect(page.getByRole("status")).toHaveText(
    "Email delivery is unavailable. Use password sign-in or contact your administrator.",
  );
  await expect(page.getByRole("button", { name: "Send sign-in link" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send reset link" })).toHaveCount(0);
  expect(
    (
      await request.post(`${stack.origin}/api/auth/sign-in/magic-link`, {
        headers,
        data: { email },
      })
    ).status(),
  ).toBe(503);
  const cleared = await stack.firstAdmin.put(path, {
    data: { enabled: false, from: null, apiKey: null },
  });
  expect(await cleared.json()).toEqual({ enabled: false, from: null, hasApiKey: false });
});

test("organization settings keep selection and invitations in sync", async ({ page }) => {
  const name = `Workspace ${randomUUID().slice(0, 8)}`;
  const email = `invite-${randomUUID()}@example.test`;
  await page.context().addCookies((await stack.firstAdmin.storageState()).cookies);
  await page.goto(`${stack.origin}/settings`);
  await page.getByRole("tab", { name: "Organizations" }).click();
  const panel = page.getByRole("tabpanel", { name: "Organizations" });
  await expect(panel.getByRole("heading", { name: "Organizations", exact: true })).toBeVisible();

  await panel.getByLabel("Organization name").fill(name);
  await expect(panel.getByLabel("URL slug")).toHaveValue(name.toLowerCase().replace(" ", "-"));
  await panel.getByRole("button", { name: "Create organization", exact: true }).click();
  await expect(panel.getByRole("heading", { name, exact: true })).toBeVisible();
  await panel.getByLabel("Email address").fill(email);
  await panel.getByRole("button", { name: "Send invitation" }).click();
  const invitation = panel.getByRole("listitem").filter({ hasText: email });
  await expect(invitation).toBeVisible();

  await panel.getByRole("button", { name: "Use personal" }).click();
  await expect(invitation).toHaveCount(0);
  await panel
    .getByRole("listitem")
    .filter({ hasText: name })
    .getByRole("button", { name: "Set active" })
    .click();
  await invitation.getByRole("button", { name: "Cancel" }).click();
  await expect(invitation).toHaveCount(0);
  await panel.getByRole("button", { name: "Delete organization" }).click();
  await panel.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(panel.getByText("Organization deleted.", { exact: true })).toBeVisible();
});

test("team board links survive sign-in and keep team tasks separate", async ({ page }) => {
  const created = await stack.firstAdmin.post("/api/auth/organization/create", {
    data: { name: "Team Board E2E", slug: `team-board-${randomUUID()}` },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: organizationId } = (await created.json()) as { id: string };
  const teamUrl = `${stack.origin}/workbench?orgId=${encodeURIComponent(organizationId)}`;
  let removed = false;
  try {
    await page.goto(teamUrl);
    await expect(page).toHaveURL(
      (url) => url.pathname === "/sign-in" && url.searchParams.get("orgId") === organizationId,
    );
    const { cookies } = await stack.firstAdmin.storageState();
    await page.context().addCookies(cookies);
    await page.reload();
    await expect(page).toHaveURL(teamUrl);
    await expect(page.getByText("Tasks are shared with members of Team Board E2E.")).toBeVisible();

    await page.getByRole("button", { name: "New task", exact: true }).click();
    await page.getByLabel("Title", { exact: true }).fill("Team E2E task");
    await page.getByRole("button", { name: "Create task", exact: true }).click();
    await expect(page.getByRole("button", { name: "Team E2E task" })).toBeVisible();

    const board = page.getByRole("combobox", { name: "Choose board" });
    await board.click();
    await page.getByRole("option", { name: "Personal board" }).click();
    await expect(page).toHaveURL(`${stack.origin}/workbench`);
    await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Team E2E task" })).toHaveCount(0);

    await board.click();
    await page.getByRole("option", { name: "Team Board E2E" }).click();
    await expect(page).toHaveURL(teamUrl);
    await expect(page.getByRole("button", { name: "Team E2E task" })).toBeVisible();

    await page.goto(`${stack.origin}/settings`);
    await page.getByRole("tab", { name: "Organizations" }).click();
    await page.getByRole("link", { name: "Open team board" }).click();
    await expect(page).toHaveURL(teamUrl);
    const teamTask = page.getByRole("button", { name: "Team E2E task" });
    await expect(teamTask).toBeVisible();
    const deleted = await stack.firstAdmin.post("/api/auth/organization/delete", {
      data: { organizationId },
    });
    removed = deleted.ok();
    expect(removed, await deleted.text()).toBe(true);
    await expect(page.getByRole("alert")).toContainText("This team board is unavailable", {
      timeout: 20_000,
    });
    await expect(teamTask).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCount(0);
  } finally {
    if (!removed) {
      await stack.firstAdmin.post("/api/auth/organization/delete", { data: { organizationId } });
    }
  }
});

test("workbench requires sign-in and saves account tasks across browsers", async ({
  browser,
  page,
}) => {
  // An existing guest board must never become an account board.
  const guestKey = "kipivo.workbench.v1:guest";
  const guestData = JSON.stringify([
    { id: "guest-task", title: "Guest draft", note: "", stage: "todo" },
  ]);
  await page.goto(stack.origin);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    guestKey,
    guestData,
  ] as const);
  await page.goto(`${stack.origin}/workbench`);
  const workbenchSignIn = (url: URL) =>
    url.pathname === "/sign-in" && url.searchParams.get("next") === "/workbench";
  await expect(page).toHaveURL(workbenchSignIn);
  await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCount(0);
  // Reuse the fixture session instead of consuming the suite's shared sign-up rate limit.
  const { id } = (await (await stack.firstAdmin.get("/api/v1/accounts/me")).json()) as {
    id: string;
  };
  await page.evaluate((accountId) => {
    localStorage.setItem(
      `kipivo.workbench.v1:account:${accountId}`,
      JSON.stringify([
        {
          id: "legacy-task",
          title: "Local account task",
          note: "From this browser",
          stage: "todo",
        },
      ]),
    );
  }, id);
  const { cookies } = await stack.firstAdmin.storageState();
  await page.context().addCookies(cookies);
  await page.reload();
  await expect(page).toHaveURL(`${stack.origin}/workbench`);
  await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Guest draft" })).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation", { name: "Workspace", exact: true })
      .getByRole("link", { name: "Administration" }),
  ).toBeVisible();

  const importTasks = page.getByRole("button", { name: "Import into this account" });
  await expect(importTasks).toBeVisible();
  await expect(
    page.getByText("Import tasks saved for this account in this browser", { exact: false }),
  ).toBeVisible();
  const beforeImport = await stack.firstAdmin.get(`/api/v1/accounts/${id}/board`);
  expect(beforeImport.ok()).toBe(true);
  expect((await beforeImport.json()).tasks).not.toContainEqual(
    expect.objectContaining({ id: "legacy-task" }),
  );
  await importTasks.click();
  await expect(page.getByText("Local tasks imported.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Local account task/ })).toBeVisible();
  await expect(importTasks).toHaveCount(0);
  const second = await browser.newContext({ storageState: { cookies, origins: [] } });
  try {
    const other = await second.newPage();
    await other.goto(`${stack.origin}/workbench`);
    await other.getByRole("button", { name: /Local account task/ }).click();
    const editor = other.getByRole("dialog");
    const title = editor.getByLabel("Title", { exact: true });
    await title.fill("A draft in the second browser");

    await page.getByRole("button", { name: /Local account task/ }).click();
    await page.getByLabel("Title", { exact: true }).fill("From the first browser");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByRole("button", { name: /From the first browser/ })).toBeVisible();

    await expect(editor.getByRole("alert")).toContainText("This task changed", {
      timeout: 20_000,
    });
    await expect(title).toHaveValue("A draft in the second browser");
    await expect(editor.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await editor.getByRole("button", { name: "Cancel" }).click();
    await expect(other.getByRole("button", { name: /From the first browser/ })).toBeVisible();

    await other.getByRole("button", { name: "New task", exact: true }).click();
    await title.fill("From the second browser");
    await editor.getByRole("button", { name: "Create task", exact: true }).click();
    await expect(
      other.getByRole("button", { name: "From the second browser", exact: true }),
    ).toBeVisible();

    await page.reload();
    for (const title of ["From the first browser", "From the second browser"]) {
      await expect(page.getByRole("button", { name: new RegExp(title) })).toBeVisible();
    }
  } finally {
    await second.close();
  }
  await page.context().clearCookies();
  await page.reload();
  await expect(page).toHaveURL(workbenchSignIn);
  await expect(page.getByRole("button", { name: "Guest draft", exact: true })).toHaveCount(0);
  expect(await page.evaluate((key) => localStorage.getItem(key), guestKey)).toBe(guestData);
  await expect(
    page.getByRole("button", { name: "From the first browser", exact: true }),
  ).toHaveCount(0);
});

for (const [provider, name, authorizeURL, authPage] of [
  ["google", "Google", "https://accounts.google.com/o/oauth2/v2/auth", "/sign-in"],
  ["github", "GitHub", "https://github.com/login/oauth/authorize", "/sign-up"],
] as const) {
  test(`${name} returns to the requested page with a member session`, async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(URL, "parse");
    });
    // Exercise two attempts per provider without sharing one test client's rate-limit bucket.
    await page.setExtraHTTPHeaders({
      "X-Forwarded-For": provider === "google" ? "198.51.100.75" : "198.51.100.76",
    });
    let cancel = true;
    await page.route(`${authorizeURL}?**`, async (route) => {
      const { searchParams } = new URL(route.request().url());
      const callback = new URL(searchParams.get("redirect_uri")!);
      expect(callback.href).toBe(`${stack.origin}/api/auth/callback/${provider}`);
      expect(searchParams.get("client_id")).toBe(`test-${provider}`);
      expect(searchParams.get("code_challenge_method")).toBe("S256");
      callback.searchParams.set("state", searchParams.get("state")!);
      callback.searchParams.set(cancel ? "error" : "code", cancel ? "access_denied" : "test-code");
      await route.fulfill({ status: 302, headers: { location: callback.href } });
    });

    await page.goto(`${stack.origin}${authPage}?next=/settings`);
    expect(await page.evaluate(() => typeof URL.parse)).toBe("undefined");
    const button = page.getByRole("button", { name: `Continue with ${name}` });
    await button.click();
    await expect(page.getByRole("alert")).toContainText("Authorization was canceled");
    await expect(page).toHaveURL(
      (url) => url.pathname === authPage && url.searchParams.get("next") === "/settings",
    );
    cancel = false;
    await button.click();
    await expect(page).toHaveURL(`${stack.origin}/settings`);
    expect(
      await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json(),
    ).toMatchObject({
      email: `${provider}-oauth@example.com`,
      role: "member",
    });
  });
}
test("GitHub revocation keeps the account and clears after reauthorization", async ({
  page,
  request,
}) => {
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.77" });
  let code = "revoked-github-code";
  await page.route("https://github.com/login/oauth/authorize?**", async (route) => {
    const { searchParams } = new URL(route.request().url());
    expect(searchParams.get("scope")).toBeFalsy();
    const callback = new URL(searchParams.get("redirect_uri")!);
    callback.searchParams.set("state", searchParams.get("state")!);
    callback.searchParams.set("code", code);
    await route.fulfill({ status: 302, headers: { location: callback.href } });
  });

  const webhook = `${stack.origin}/api/auth/webhooks/github`;
  const status = `${stack.origin}/api/auth/github-authorization`;
  const payload = '{\n  "action": "revoked", "sender": { "id": 12345, "login": "测试" }\n}';
  const signature = `sha256=${createHmac("sha256", githubWebhookSecret).update(payload).digest("hex")}`;
  const headers = {
    "Content-Type": "application/json",
    "X-GitHub-Event": "github_app_authorization",
    "X-GitHub-Delivery": randomUUID(),
    "X-Hub-Signature-256": signature,
  };
  expect((await request.get(status)).status()).toBe(401);
  expect((await request.post(webhook, { headers, data: payload.trimEnd() + " " })).status()).toBe(
    401,
  );
  expect(
    (
      await request.post(webhook, {
        headers: { ...headers, "X-GitHub-Event": "ping" },
        data: payload,
      })
    ).status(),
  ).toBe(204);

  const signIn = async () => {
    await page.goto(`${stack.origin}/sign-in?next=/settings`);
    await page.getByRole("button", { name: "Continue with GitHub" }).click();
    await expect(page).toHaveURL(`${stack.origin}/settings`);
  };
  await signIn();
  const original = await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json();
  expect(await (await page.request.get(status)).json()).toEqual({ needsReauthorization: false });

  const firstDelivery = await request.post(webhook, { headers, data: payload });
  expect(firstDelivery.status(), await firstDelivery.text()).toBe(503);
  expect(await (await page.request.get(status)).json()).toEqual({ needsReauthorization: false });
  const retry = await request.post(webhook, { headers, data: payload });
  expect(retry.status(), await retry.text()).toBe(204);
  await page.reload();
  await expect(page.getByText("GitHub authorization was revoked")).toBeVisible();
  expect(await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject(
    {
      id: original.id,
    },
  );

  const signedOut = await page.request.post(`${stack.origin}/api/auth/sign-out`, {
    headers: { Origin: stack.origin },
    data: {},
  });
  expect(signedOut.ok()).toBe(true);
  code = "reauthorized-github-code";
  await signIn();
  expect(await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject(
    {
      id: original.id,
    },
  );
  for (const delivery of [headers["X-GitHub-Delivery"], randomUUID()]) {
    const response = await request.post(webhook, {
      headers: { ...headers, "X-GitHub-Delivery": delivery },
      data: payload,
    });
    expect(response.status(), await response.text()).toBe(204);
  }
  expect(await (await page.request.get(status)).json()).toEqual({ needsReauthorization: false });
});

test("email registration requires server-verified Turnstile and refreshes a rejected widget", async ({
  page,
  request,
}) => {
  const [upstreamPort, webPort] = await availablePorts(2);
  const webOrigin = `http://127.0.0.1:${webPort}`;
  const upstream = `http://127.0.0.1:${upstreamPort}`;
  const server = launchBuiltApi(
    upstreamPort,
    {
      DATABASE_URL: stack.database.url,
      AUTH_URL: webOrigin,
      AUTH_SECRET: authSecret,
      API_TRUST_PROXY: "true",
      TURNSTILE_SITE_KEY: "site-key-for-e2e",
      TURNSTILE_SECRET_KEY: "secret-key-for-e2e",
    },
    authPreload,
  );
  let frontend: ReturnType<typeof launch> | undefined;
  try {
    await server.waitFor(async () => (await fetch(`${upstream}/readyz`)).ok);
    frontend = launch([".output/server/index.mjs"], join(repoRoot, "apps/web"), {
      PORT: String(webPort),
      HOST: "127.0.0.1",
      API_ORIGIN: upstream,
    });
    await frontend.waitFor(() => healthy(webOrigin));

    const methods = await request.get(`${webOrigin}/api/auth/registration-methods`);
    expect(await methods.json()).toEqual({
      turnstile: { siteKey: "site-key-for-e2e", action: "sign_up" },
    });
    const data = {
      name: "Turnstile E2E",
      email: `turnstile-${randomUUID()}@example.com`,
      password: "kipivo-test-password-123",
    };
    const rejectedTokens = [
      ["", 400],
      ["wrong-action", 403],
      ["wrong-host", 403],
      ["service-error", 500],
    ] as const;
    for (const [index, [token, status]] of rejectedTokens.entries()) {
      const response = await request.post(`${upstream}/api/auth/sign-up/email`, {
        data,
        headers: {
          Origin: webOrigin,
          "X-Forwarded-For": `198.51.100.${index + 10}`,
          ...(token ? { "X-Captcha-Response": token } : {}),
        },
      });
      expect(response.status()).toBe(status);
    }

    const turnstileScript = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    await page.route(turnstileScript, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `
          let attempt = 0;
          window.turnstile = {
            render(container, options) {
              const widget = document.createElement("button");
              widget.id = "test-turnstile";
              widget.type = "button";
              widget.lang = options.language;
              widget.textContent = "Complete security check";
              widget.onclick = () => options.callback(attempt++ === 0 ? "rejected-token" : "valid-token");
              container.append(widget);
              return widget.id;
            },
            remove(id) { document.getElementById(id)?.remove(); },
          };
        `,
      }),
    );
    await page.route(turnstileScript, (route) => route.abort(), { times: 1 });
    let configRequests = 0;
    page.on("request", (request) => {
      if (request.url() === `${webOrigin}/api/auth/registration-methods`) configRequests++;
    });
    await page.goto(`${webOrigin}/sign-up`);
    await page.getByLabel("Name", { exact: true }).fill(data.name);
    await page.getByLabel("Email", { exact: true }).fill(data.email);
    await page.getByLabel("Password", { exact: true }).fill(data.password);
    const submit = page.locator('form button[type="submit"]');
    const widget = page.getByRole("button", { name: "Complete security check" });
    await expect(submit).toBeDisabled();
    await expect(page.getByRole("alert")).toHaveText("Could not load the security check.");
    await page.getByRole("button", { name: "Retry security check" }).click();
    await expect(widget).toHaveAttribute("lang", "en");
    await widget.click();
    await submit.click();
    await expect(page.getByRole("alert")).toContainText("Security verification failed.");
    await expect(submit).toBeDisabled();
    await widget.click();
    await expect(submit).toBeEnabled();
    const requestsBeforeLanguageChange = configRequests;
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "简体中文", exact: true }).click();
    await expect(widget).toHaveAttribute("lang", "zh-cn");
    await expect(submit).toBeDisabled();
    expect(configRequests).toBe(requestsBeforeLanguageChange);
    await widget.click();
    await submit.click();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`${webOrigin}/api/auth/get-session`)).json())?.user.email,
      )
      .toBe(data.email);
  } finally {
    await frontend?.stop();
    await server.stop();
  }
});
