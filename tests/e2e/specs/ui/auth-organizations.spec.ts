import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { registerAuthStack } from "../../fixtures/auth-stack";

const stack = registerAuthStack();

test("organization settings keep selection and invitations in sync", async ({ page }) => {
  const name = `Workspace ${randomUUID().slice(0, 8)}`;
  const email = `invite-${randomUUID()}@example.test`;
  await page.context().addCookies((await stack.firstAdmin.storageState()).cookies);
  await page.goto(`${stack.origin}/settings`);
  await page.getByRole("tab", { name: "Organizations" }).click();
  const panel = page.getByRole("tabpanel", { name: "Organizations" });
  await expect(
    panel.getByRole("heading", { level: 2, name: "Organizations", exact: true }),
  ).toBeVisible();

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
