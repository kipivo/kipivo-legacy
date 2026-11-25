import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { githubWebhookSecret, registerAuthStack } from "../../fixtures/auth-stack";

const stack = registerAuthStack();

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
