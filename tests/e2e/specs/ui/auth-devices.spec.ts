import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { registerAuthStack } from "../../fixtures/auth-stack";

const stack = registerAuthStack();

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

    await expect(dialog.getByRole("heading", { name: "Active sessions" })).toBeFocused();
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

  const current = await page.request.get(listUrl);
  expect(current.ok()).toBe(true);
  const [{ id: currentSessionId }] = await current.json();
  const sql = postgres(stack.database.url, { max: 1 });
  try {
    await sql`update auth_session set created_at = now() - interval '25 hours' where id = ${currentSessionId}`;
  } finally {
    await sql.end();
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
