import { expect, type Page } from "@playwright/test";
import { test } from "../../fixtures/local-runs";
import { mockPersonalBoard } from "../../fixtures/workbench";

const desktop = { width: 1280, height: 800 };
const narrow = { width: 360, height: 640 };
const workspaceLoading = '[data-slot="workspace-loading"]';

function deferredResponse() {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { pending, release };
}

function workspace(page: Page) {
  return page.getByRole("navigation", { name: "Workspace", exact: true });
}

function runsHeading(page: Page) {
  return page.getByRole("heading", { name: "Local runs", level: 1 });
}

async function mockAdmin(
  page: Page,
  permissions = ["accounts.read", "settings.manage", "audit.read"],
) {
  const user = { id: "test-admin", name: "Administrator", email: "admin@example.test" };
  await page.route("**/rpc/setup/get", (route) =>
    route.fulfill({ json: { json: { open: false } } }),
  );
  await page.route("**/rpc/auth/session/get", (route) =>
    route.fulfill({
      json: {
        json: {
          user,
          session: { id: "admin-session" },
          account: { ...user, role: "admin", permissions, settings: { menuLabel: "name" } },
        },
      },
    }),
  );
}

async function expectCurrentRuns(page: Page) {
  const nav = workspace(page);
  await expect(nav).toHaveCount(1);
  await expect(nav.getByRole("link", { name: "Local runs", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
}

async function expectSidebar(page: Page) {
  await expect
    .poll(
      async () => {
        const nav = await workspace(page).boundingBox();
        const heading = await runsHeading(page).boundingBox();
        return nav && heading ? nav.x + nav.width <= heading.x : false;
      },
      { message: "Workspace navigation is to the left of the run content" },
    )
    .toBe(true);
}

for (const [locale, docsPath] of [
  ["en-US", "/docs"],
  ["zh-CN", "/docs/zh-CN"],
] as const) {
  test.describe(`with browser language ${locale}`, () => {
    test.use({ locale });

    test("workspace Docs opens a localized document on desktop and mobile", async ({
      page,
      context,
      localWeb,
    }) => {
      const docsUrl = `${localWeb.origin}${docsPath}`;
      await context.route(docsUrl, (route) => {
        expect(route.request().isNavigationRequest()).toBe(true);
        return route.fulfill({ contentType: "text/html", body: "<h1>Documentation</h1>" });
      });
      await page.setViewportSize(desktop);
      const workspaceUrl = `${localWeb.origin}/runs`;
      await page.goto(workspaceUrl);
      const nav = workspace(page);
      const reference = nav.getByRole("list", { name: "Reference" });
      const docs = reference.getByRole("link", { name: "Docs", exact: true });
      await expect(reference.getByRole("link")).toHaveText(["Docs", "Home"]);
      await expect(docs).toHaveAttribute("href", docsPath);

      const [newTab] = await Promise.all([
        context.waitForEvent("page"),
        docs.click({ modifiers: ["ControlOrMeta"] }),
      ]);
      await expect(newTab).toHaveURL(docsUrl);
      await expect(newTab.getByRole("heading", { name: "Documentation" })).toBeVisible();
      await newTab.close();
      await expect(page).toHaveURL(workspaceUrl);

      await page.setViewportSize(narrow);
      const more = nav.getByRole("button", { name: "More destinations" });
      await expect(more).toBeEnabled();
      await more.press("Enter");
      const menu = page.getByRole("menu");
      await expect(menu.getByRole("menuitem")).toHaveText(["Docs", "Home"]);
      const menuDocs = menu.getByRole("menuitem", { name: "Docs", exact: true });
      await expect(menuDocs).toHaveAttribute("href", docsPath);
      await expect(menuDocs).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(docsUrl);
      await expect(page.getByRole("heading", { name: "Documentation" })).toBeVisible();
    });
  });
}

test("the skip link moves keyboard focus to workspace content", async ({ page, localWeb }) => {
  await page.goto(`${localWeb.origin}/runs`);
  const skip = page.getByRole("link", { name: "Skip to content" });
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("the workspace restores an existing sidebar preference after hydration", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "kipivo-sidebar",
      JSON.stringify({ state: { collapsed: true }, version: 0 }),
    );
  });
  const scripts = deferredResponse();
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script") await scripts.pending;
    await route.fallback();
  });
  const shell = page.locator(".workspace-shell");
  try {
    await page.goto(`${localWeb.origin}/workbench`, { waitUntil: "commit" });
    await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeDisabled();
    await expect(shell).not.toHaveAttribute("data-sidebar-collapsed");
  } finally {
    scripts.release();
  }
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeEnabled();
  await expect(shell).toHaveAttribute("data-sidebar-collapsed", "");
  await expect(page.locator("html")).not.toHaveAttribute("data-sidebar-collapsed");
});

test("desktop sidebar preference persists across routes, reloads and mobile layouts", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  await page.setViewportSize({ width: 2560, height: desktop.height });
  await page.goto(`${localWeb.origin}/workbench`);
  const collapse = page.getByRole("button", { name: "Collapse sidebar" });
  const expand = page.getByRole("button", { name: "Expand sidebar" });
  const sidebar = page.locator("#workspace-sidebar");
  const toggleInset = () =>
    page.locator('button[aria-controls="workspace-sidebar"]').evaluate((button) => {
      const sidebar = document.getElementById("workspace-sidebar")!;
      return button.getBoundingClientRect().left - sidebar.getBoundingClientRect().right;
    });
  const theme = page
    .getByRole("banner")
    .getByRole("button", { name: /^Switch to (light|dark) theme$/ });
  const workbenchLabel = workspace(page).getByText("Workbench", { exact: true });
  await expect(workbenchLabel).toBeVisible();
  const expandedWidth = await sidebar.evaluate((element) => element.clientWidth);
  await expect(collapse).toBeEnabled();
  await expect.poll(toggleInset).toBe(12);
  await collapse.press("Enter");
  await expect(expand).toHaveAttribute("aria-expanded", "false");
  await expect.poll(toggleInset).toBe(12);
  await page.keyboard.press("Tab");
  await expect(theme).toBeFocused();
  await expect(workbenchLabel).toBeHidden();
  await expect
    .poll(() => sidebar.evaluate((element) => element.clientWidth))
    .toBeLessThan(expandedWidth);

  await workspace(page).getByRole("link", { name: "Local runs", exact: true }).click();
  await expect(page).toHaveURL(`${localWeb.origin}/runs`);
  await expect(expand).toBeVisible();
  await page.reload();
  await expect(expand).toBeVisible();
  await page.setViewportSize(narrow);
  await expect(expand).toBeHidden();
  await theme.click();
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");
  await expect(theme).toHaveAccessibleName("Switch to dark theme");
  await expect(workbenchLabel).toBeVisible();
  await page.setViewportSize(desktop);
  await expect(workbenchLabel).toBeHidden();
  await expand.click();
  await page.reload();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await expect(workbenchLabel).toBeVisible();
  await expect.poll(() => sidebar.evaluate((element) => element.clientWidth)).toBe(expandedWidth);
});

test("the workspace waits for the session before showing account navigation", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  const sessionResponse = deferredResponse();
  await page.route("**/rpc/auth/session/get", async (route) => {
    await sessionResponse.pending;
    await route.fallback();
  });

  await page.setViewportSize(desktop);
  const nav = workspace(page);
  try {
    await Promise.all([
      page.waitForRequest("**/rpc/auth/session/get"),
      page.goto(`${localWeb.origin}/workbench`),
    ]);
    await expect(nav).toHaveAttribute("aria-busy", "true");
    await expect(nav.getByRole("link", { name: "Workbench", exact: true })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: "Docs", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveCount(0);
    await expect(page.getByRole("main").locator(workspaceLoading)).toBeVisible();

    sessionResponse.release();
    await expect(nav.getByRole("link", { name: "Workbench", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();
    await expect(nav).not.toHaveAttribute("aria-busy", "true");
  } finally {
    sessionResponse.release();
  }
});

test("slow workspace data uses the same content skeleton while the sidebar stays interactive", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  const filesResponse = deferredResponse();
  const runsResponse = deferredResponse();
  await page.route("**/rpc/files/list", async (route) => {
    await filesResponse.pending;
    await route.fulfill({
      json: { json: { items: [], quota: { usedBytes: 0, reservedBytes: 0, limitBytes: 8 } } },
    });
  });
  await page.route("**/api/local/runs/events", async (route) => {
    await runsResponse.pending;
    await route.fulfill({ status: 503, json: { error: "Local runner is offline." } });
  });
  await page.setViewportSize(desktop);
  await page.goto(`${localWeb.origin}/workbench`);
  await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();

  const nav = workspace(page);
  const sidebar = await nav.elementHandle();
  const skeleton = page.getByRole("main").getByRole("status").and(page.locator(workspaceLoading));
  const files = nav.getByRole("link", { name: "Files", exact: true });
  const runs = nav.getByRole("link", { name: "Local runs", exact: true });

  try {
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    const expand = page.getByRole("button", { name: "Expand sidebar" });
    await Promise.all([page.waitForRequest("**/rpc/files/list"), files.click()]);
    await expect(files).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Files");
    await expect(skeleton).toBeVisible();
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(await sidebar.evaluate((element) => element.isConnected)).toBe(true);

    // Leave Files while its list request is still unresolved.
    await Promise.all([page.waitForRequest("**/api/local/runs/events"), runs.click()]);
    await expectCurrentRuns(page);
    await expect(skeleton).toBeVisible();
    await expect(expand).toHaveAttribute("aria-expanded", "false");
    expect(await sidebar.evaluate((element) => element.isConnected)).toBe(true);

    filesResponse.release();
    runsResponse.release();
    await expect(page.getByRole("heading", { name: "Connect your local runner" })).toBeVisible();
    await expect(page).toHaveURL(`${localWeb.origin}/runs`);
    await expect(skeleton).toHaveCount(0);
    await expectCurrentRuns(page);
    expect(await sidebar.evaluate((element) => element.isConnected)).toBe(true);
  } finally {
    filesResponse.release();
    runsResponse.release();
  }
});

test("a fast workspace route change does not flash a content skeleton", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  await page.setViewportSize(desktop);
  await page.goto(`${localWeb.origin}/workbench`);
  await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();

  const main = page.getByRole("main");
  const nav = workspace(page);
  const settings = nav.getByRole("link", { name: "Settings", exact: true });
  const personalSettings = main.getByRole("region", { name: "Personal settings" });
  // Prime the Settings route so this measures a fast transition on a cold dev server too.
  await settings.click();
  await expect(personalSettings).toBeVisible();
  await nav.getByRole("link", { name: "Workbench", exact: true }).click();
  await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();

  const observedSkeleton = await page.evaluateHandle((selector) => {
    const seen = { value: Boolean(document.querySelector(selector)) };
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches(selector) || node.querySelector(selector))) {
            seen.value = true;
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
    return seen;
  }, workspaceLoading);

  await settings.click();
  await expect(page).toHaveURL(`${localWeb.origin}/settings`);
  await expect(personalSettings).toBeVisible();
  await expect(settings).toHaveAttribute("aria-current", "page");
  expect(await observedSkeleton.jsonValue()).toEqual({ value: false });
});

test("desktop workspace navigation is a sidebar and follows browser history", async ({
  page,
  localWeb,
}) => {
  await page.setViewportSize(desktop);
  const runsUrl = `${localWeb.origin}/runs`;
  await page.goto(runsUrl);
  await expectCurrentRuns(page);
  await expectSidebar(page);
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  await expect(workspace(page).getByRole("link", { name: "Workbench", exact: true })).toHaveCount(
    0,
  );

  await workspace(page).getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(`${localWeb.origin}/`);
  await expect(workspace(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(runsUrl);
  await expectCurrentRuns(page);
  await expectSidebar(page);
  await page.goForward();
  await expect(page).toHaveURL(`${localWeb.origin}/`);
  await expect(workspace(page)).toHaveCount(0);

  await page.goto(`${localWeb.origin}/sign-in`);
  await expect(page.getByRole("heading", { name: "Sign in to Kipivo", level: 1 })).toBeVisible();
  await expect(workspace(page)).toHaveCount(0);
});

test("narrow workspace navigation sits at the viewport bottom without horizontal overflow", async ({
  page,
  localWeb,
}) => {
  await page.setViewportSize(desktop);
  const runsUrl = `${localWeb.origin}/runs`;
  await page.goto(runsUrl);
  await expectCurrentRuns(page);

  await page.setViewportSize(narrow);
  await expect(page).toHaveURL(runsUrl);
  await expectCurrentRuns(page);
  const nav = workspace(page);
  await expect(nav).toBeInViewport({ ratio: 1 });
  await expect
    .poll(
      () => nav.evaluate((element) => window.innerHeight - element.getBoundingClientRect().bottom),
      {
        message: "Workspace navigation is near the bottom edge of the viewport",
      },
    )
    .toBeLessThanOrEqual(24);
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      {
        message: "The run page fits the narrow viewport",
      },
    )
    .toBeLessThanOrEqual(1);

  await page.setViewportSize(desktop);
  await expectCurrentRuns(page);
  await expectSidebar(page);
});

test("the first tab on the homepage can skip the header", async ({ page, localWeb }) => {
  await page.goto(localWeb.origin);
  const main = page.getByRole("main");
  const workbench = main.getByRole("link", { name: "Sign in to workbench", exact: true });
  await expect(workbench).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(main).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(workbench).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(
    (url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/workbench",
  );
});

test("the short desktop sidebar reveals the current admin page and keeps account controls visible", async ({
  page,
  localWeb,
}) => {
  await mockAdmin(page);
  await page.setViewportSize({ width: 1024, height: 350 });
  await page.goto(`${localWeb.origin}/admin/audit`);
  const nav = workspace(page);
  const audit = nav.getByRole("link", { name: "Audit log", exact: true });
  await expect(audit).toHaveAttribute("aria-current", "page");
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(audit).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Account menu" })).toBeInViewport({ ratio: 1 });

  await page.getByRole("button", { name: "Collapse sidebar" }).press("Enter");
  await page.getByRole("link", { name: "Kipivo workbench", exact: true }).focus();
  await page.keyboard.press("Tab");
  const workbench = nav.getByRole("link", { name: "Workbench", exact: true });
  await expect(workbench).toBeFocused();
  await expect(workbench).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("tooltip", { name: "Workbench" })).toBeVisible();
});

test("administrative navigation uses each destination's permission", async ({ page, localWeb }) => {
  await mockAdmin(page, ["accounts.read"]);
  await page.setViewportSize(desktop);
  await page.goto(`${localWeb.origin}/admin`);
  const nav = workspace(page);
  await expect(nav.getByRole("link", { name: "Administration", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(nav.getByRole("link", { name: "Accounts", exact: true })).toBeVisible();
  for (const name of ["Configuration center", "Audit log"]) {
    await expect(nav.getByRole("link", { name, exact: true })).toHaveCount(0);
  }

  await page.setViewportSize(narrow);
  await nav
    .getByRole("button", { name: "More destinations, current page: Administration" })
    .click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Accounts", exact: true })).toBeVisible();
  for (const name of ["Configuration center", "Audit log"]) {
    await expect(menu.getByRole("menuitem", { name, exact: true })).toHaveCount(0);
  }
});

test("short mobile menus scroll to administrative links and preserve the four primary destinations", async ({
  page,
  localWeb,
}) => {
  await mockAdmin(page);
  await page.setViewportSize({ width: 360, height: 352 });
  await page.goto(`${localWeb.origin}/runs`);
  const nav = workspace(page);
  for (const name of ["Workbench", "Files", "Local runs", "Settings"]) {
    const link = nav.getByRole("link", { name, exact: true });
    await expect(link).toBeInViewport({ ratio: 1 });
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await expect(nav.getByRole("link")).toHaveCount(4);

  const more = nav.getByRole("button", { name: /^More destinations/ });
  await more.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Configuration center" })).toBeVisible();
  await page.keyboard.press("End");
  const home = menu.getByRole("menuitem", { name: "Home", exact: true });
  await expect(home).toBeFocused();
  await expect(home).toBeInViewport({ ratio: 1 });
  expect(await menu.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  const audit = menu.getByRole("menuitem", { name: "Audit log", exact: true });
  await expect(audit).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${localWeb.origin}/admin/audit`);
  await expect(more).toHaveAccessibleName("More destinations, current page: Audit log");
  await more.press("Enter");
  await expect(audit).toHaveAttribute("aria-current", "page");
  await expect(menu.locator('[aria-current="page"]')).toHaveCount(1);
});
