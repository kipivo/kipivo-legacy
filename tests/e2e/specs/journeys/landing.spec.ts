import { expect } from "@playwright/test";
import { test } from "../../fixtures/local-runs";

test("desktop navigation follows the reading position and browser history", async ({
  page,
  localWeb,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${localWeb.origin}/?source=overview`);

  const nav = page.getByRole("navigation", { name: "On this page" });
  const currentLink = nav.locator('a[aria-current="location"]');
  await expect(currentLink).toHaveCount(0);

  await nav.getByRole("link", { name: "Example run" }).press("Enter");
  await expect(page).toHaveURL((url) => url.hash === "#example");
  const example = page.getByRole("region", { name: "Read a run, line by line." });
  await expect(example).toBeFocused();
  await expect(currentLink).toHaveText("Example run");

  const quickstart = page.getByRole("region", { name: "Run it locally." });
  await quickstart.evaluate((section) => section.scrollIntoView());
  await expect(currentLink).toHaveText("Quickstart");
  await expect(page).toHaveURL((url) => url.hash === "#example");

  await nav.getByRole("link", { name: "Quickstart" }).click();
  await expect(page).toHaveURL((url) => url.hash === "#quickstart");
  await expect(currentLink).toHaveText("Quickstart");
  await page.getByRole("button", { name: "Back to top" }).press("Enter");
  await expect(page).toHaveURL(`${localWeb.origin}/?source=overview`);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(currentLink).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL((url) => url.hash === "#quickstart");
  await expect(currentLink).toHaveText("Quickstart");

  await page.goForward();
  await expect(page).toHaveURL(`${localWeb.origin}/?source=overview`);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(currentLink).toHaveCount(0);
});

test.describe("with JavaScript disabled", () => {
  test.use({ javaScriptEnabled: false });

  test("the old guide fragment points to a native link to Docs", async ({ page, localWeb }) => {
    await page.goto(localWeb.origin + "/#workspace-guide");
    const link = page.locator("#workspace-guide");
    await expect(link).toHaveAccessibleName("Workspace guide");
    await expect(link).toHaveAttribute("href", "/docs/workspace-guide");
  });

  test("home visitors can read the server-rendered sample run", async ({ page, localWeb }) => {
    await page.goto(localWeb.origin);
    await page.getByRole("link", { name: "Explore a sample run" }).click();
    const example = page.getByRole("region", { name: "Read a run, line by line." });
    await expect(example.getByRole("status")).toHaveText(/Succeeded\s*Exit code 0/);
    await expect(example.getByRole("button", { name: "Failing check" })).toBeDisabled();
    await expect(example.getByRole("button", { name: "Passing check" })).toBeDisabled();
  });
});

test("home visitors can inspect a sample, copy local commands and find the workspace guide", async ({
  page,
  context,
  localWeb,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: localWeb.origin,
  });
  await page.setViewportSize({ width: 360, height: 780 });
  const runnerRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/local/runs"))
      runnerRequests.push(request.url());
  });
  await page.goto(localWeb.origin);
  const backToTop = page.getByRole("button", { name: "Back to top" });
  await expect(backToTop).toBeHidden();
  const menu = page.getByRole("button", { name: "Open navigation" });
  const drawer = page.getByRole("dialog", { name: "On this page" });
  await expect(drawer).toBeHidden();
  await menu.click();
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("radio", { name: "System", exact: true })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(menu).toBeFocused();
  await menu.click();
  const homeNav = drawer.getByRole("navigation", { name: "On this page" });
  const exampleLink = homeNav.getByRole("link", { name: "Example run" });
  await exampleLink.click();
  await expect(drawer).toBeHidden();
  await expect(page).toHaveURL((url) => url.hash === "#example");
  const example = page.getByRole("region", { name: "Read a run, line by line." });
  await expect(example.getByRole("heading")).toBeInViewport();
  await expect(example).toBeFocused();
  await menu.press("Enter");
  await expect(exampleLink).toHaveAttribute("aria-current", "location");
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  const status = example.getByRole("status");
  const failing = example.getByRole("button", { name: "Failing check" });
  const passing = example.getByRole("button", { name: "Passing check" });
  await failing.click();
  await expect(failing).toHaveAttribute("aria-pressed", "true");
  await expect(status).toHaveText(/Failed\s*Exit code 1/);
  await expect(example.getByRole("list")).toContainText("src/example.ts");
  await passing.click();
  await expect(passing).toHaveAttribute("aria-pressed", "true");
  await expect(status).toHaveText(/Succeeded\s*Exit code 0/);
  const footer = page.getByRole("contentinfo");
  await expect(footer.getByRole("link", { name: "GitHub" })).toHaveAttribute(
    "href",
    "https://github.com/kipivo/kipivo",
  );
  const footerNav = footer.getByRole("navigation", { name: "Footer" });
  await footerNav.getByRole("link", { name: "Quickstart" }).click();
  await expect(page).toHaveURL((url) => url.hash === "#quickstart");
  const quickstart = page.getByRole("region", { name: "Run it locally." });
  await quickstart.getByRole("button", { name: "Copy commands: Read the result" }).click();
  await expect(backToTop).toBeInViewport();
  await expect(quickstart.getByText("Copied", { exact: true })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const commands = copied
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  expect(commands).toEqual([
    'bun run kpdev runner status "$id"',
    'bun run kpdev runner logs "$id"',
  ]);
  await expect(footerNav.getByRole("link", { name: "Workspace guide" })).toHaveAttribute(
    "href",
    "/docs/workspace-guide",
  );
  await backToTop.focus();
  await backToTop.press("Enter");
  const header = page.getByRole("banner");
  await expect(header).toBeInViewport();
  await expect(header).toBeFocused();
  await expect(backToTop).toBeHidden();
  await expect(page).toHaveURL((url) => url.hash === "");
  expect(runnerRequests).toEqual([]);
});
