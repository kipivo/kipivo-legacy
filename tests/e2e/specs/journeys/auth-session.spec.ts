import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { authPreload, authSecret, registerAuthStack } from "../../fixtures/auth-stack";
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
