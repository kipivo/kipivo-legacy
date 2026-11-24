import { expect } from "@playwright/test";
import { test } from "../../fixtures/local-runs";

const resultCommands = 'bun run kpdev runner status "$id"\nbun run kpdev runner logs "$id"';

test("keyboard users can copy the full command when clipboard access is denied", async ({
  page,
  context,
  localWeb,
}) => {
  await context.grantPermissions(["clipboard-read"], { origin: localWeb.origin });
  await page.route(`${localWeb.origin}/`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "permissions-policy": "clipboard-write=()" },
    });
  });

  await page.goto(`${localWeb.origin}/#quickstart`);
  const button = page.getByRole("button", { name: "Copy commands: Read the result" });
  await expect(button).toBeEnabled();
  await button.press("Enter");

  const field = page.getByRole("textbox", { name: "Commands for Read the result" });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(resultCommands);
  await expect(field).toHaveAccessibleDescription(/Copy the commands below manually/);
  await page.keyboard.press("ControlOrMeta+c");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(resultCommands);

  await field.press("ArrowLeft");
  await button.press("Enter");
  await expect(field).toBeFocused();
  await expect(field).toHaveJSProperty("selectionStart", 0);
  await expect(field).toHaveJSProperty("selectionEnd", resultCommands.length);
});

test.describe("on a touch device using plain HTTP", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

  test("offers the exact commands for manual copying", async ({ page, localWeb }) => {
    const insecureOrigin = "http://kipivo.test";
    await page.route(`${insecureOrigin}/**`, async (route) => {
      const upstream = new URL(route.request().url());
      const response = await route.fetch({
        url: new URL(upstream.pathname + upstream.search, localWeb.origin).href,
      });
      await route.fulfill({ response });
    });
    await page.goto(`${insecureOrigin}/#quickstart`, { waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    expect(await page.evaluate(() => typeof navigator.clipboard)).toBe("undefined");

    const button = page.getByRole("button", { name: "Copy commands: Read the result" });
    await button.tap();
    const field = page.getByRole("textbox", { name: "Commands for Read the result" });
    await expect(field).toBeInViewport();
    await expect(field).toHaveValue(resultCommands);
    await expect(field).toHaveJSProperty("selectionStart", 0);
    await expect(field).toHaveJSProperty("selectionEnd", resultCommands.length);
  });
});
