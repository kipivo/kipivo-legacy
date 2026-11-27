import { expect, type Locator, type Page } from "@playwright/test";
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

test("the workspace settings shortcut respects task editing and the account menu", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  await page.setViewportSize(desktop);
  await page.goto(`${localWeb.origin}/workbench`);
  const settings = workspace(page).getByRole("link", { name: "Settings", exact: true });
  const shortcut = "ControlOrMeta+Shift+Comma";
  await expect(settings).toHaveAttribute("aria-keyshortcuts", /^(Shift\+Meta|Control\+Shift)\+,$/);
  await expect(settings.locator("kbd")).toBeVisible();

  await page.getByRole("button", { name: "Add task to In progress", exact: true }).click();
  const title = page.getByRole("textbox", { name: "Task title" });
  await title.fill("Draft task");
  await title.press(shortcut);
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("Draft task");
  await title.press("Escape");

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.keyboard.press(shortcut);
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");

  await settings.press(shortcut);
  await expect(page).toHaveURL(`${localWeb.origin}/settings`);
  await expect(page.getByRole("region", { name: "Personal settings" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(`${localWeb.origin}/workbench`);
});

for (const theme of ["light", "dark"] as const) {
  test(`the workbench and personal settings use the homepage primary color in ${theme} mode`, async ({
    page,
    localWeb,
  }) => {
    await page.addInitScript((value) => localStorage.setItem("kipivo-theme", value), theme);
    await mockPersonalBoard(page);
    await page.setViewportSize(desktop);
    await page.goto(localWeb.origin);
    const html = page.locator("html");
    await expect(html).toHaveCSS("color-scheme", theme);
    const primary = await html.evaluate((element) =>
      getComputedStyle(element).getPropertyValue("--primary").trim(),
    );

    await page.goto(`${localWeb.origin}/workbench`);
    await expect(html).toHaveCSS("color-scheme", theme);
    await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCSS(
      "background-color",
      primary,
    );
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Personal settings" });
    await expect(dialog.getByRole("tab", { name: "Profile", selected: true })).toHaveCSS(
      "background-color",
      primary,
    );
  });
}

test("personal settings filters shortcuts on the page and in the account dialog", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  await page.setViewportSize(desktop);
  const workbench = `${localWeb.origin}/workbench`;
  await page.goto(workbench);
  const settings = workspace(page).getByRole("link", { name: "Settings", exact: true });
  const hint = settings.locator("kbd");
  await expect(hint).toBeVisible();
  const shortcut = await hint.innerText();

  async function expectShortcuts(container: Locator) {
    await container.getByRole("tab", { name: "Keyboard shortcuts" }).press("Enter");
    const panel = container.getByRole("tabpanel", { name: "Keyboard shortcuts" });
    const openSettings = panel.getByText("Open personal settings", { exact: true });
    const discardDraft = panel.getByText("Discard quick-add draft", { exact: true });
    const search = panel.getByRole("searchbox", { name: "Search shortcuts" });
    await expect(openSettings).toBeVisible();
    await expect(panel.getByText(shortcut, { exact: true })).toBeVisible();
    await expect(panel.getByText("Create task in quick add", { exact: true })).toBeVisible();
    await expect(panel.getByText("Clear task search", { exact: true })).toBeVisible();

    await search.fill("draft");
    await expect(discardDraft).toBeVisible();
    await expect(openSettings).toBeHidden();
    await search.fill(shortcut);
    await expect(openSettings).toBeVisible();
    await expect(discardDraft).toBeHidden();
    await search.fill("no-such-shortcut");
    await expect(panel.getByText(/no (matching )?shortcuts|no results/i)).toBeVisible();
    await expect(openSettings).toBeHidden();

    await panel.getByRole("button", { name: "Clear search" }).click();
    await expect(search).toHaveValue("");
    await expect(openSettings).toBeVisible();
    await expect(discardDraft).toBeVisible();
  }

  await settings.click();
  await expectShortcuts(page.getByRole("region", { name: "Personal settings" }));

  await page.goBack();
  await page.setViewportSize(narrow);
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await expectShortcuts(page.getByRole("dialog", { name: "Personal settings" }));
  await expect(page).toHaveURL(workbench);
});

test("Chinese personal settings localize forms, feedback and shortcuts", async ({
  page,
  localWeb,
}) => {
  await page.context().addCookies([{ name: "locale", value: "zh-CN", url: localWeb.origin }]);
  const { accountId } = await mockPersonalBoard(page);
  await page.route("**/api/auth/change-email", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/auth/list-accounts", (route) =>
    route.fulfill({ json: [{ providerId: "credential", userId: accountId }] }),
  );
  await page.route("**/api/auth/passkey/list-user-passkeys", (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route("**/api/auth/devices", (route) =>
    route.fulfill({
      json: [
        { id: "board-session", userAgent: "Firefox/128.0", expiresAt: "2099-01-01T12:00:00Z" },
        { id: "other-session", userAgent: "Chrome/128.0", expiresAt: "2099-01-01T12:00:00Z" },
      ],
    }),
  );
  await page.route("**/api/auth/devices/revoke", (route) => route.fulfill({ json: {} }));
  await page.route("**/api/auth/oauth2/get-consents", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/auth/organization/create", (route) =>
    route.fulfill({ status: 409, json: {} }),
  );
  await page.setViewportSize(desktop);
  await page.goto(`${localWeb.origin}/workbench`);
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "个人设置" });
  await expect(dialog.getByRole("button", { name: "关闭个人设置" })).toBeVisible();
  const tabs = dialog.getByRole("tablist", { name: "个人设置分类" });
  await expect(tabs.getByRole("tab")).toHaveText([
    "个人资料",
    "偏好",
    "键盘快捷键",
    "安全",
    "设备",
    "组织",
  ]);
  await expect(dialog.getByRole("heading", { name: "个人资料" })).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "显示名称" })).toBeVisible();
  await dialog.getByRole("textbox", { name: "新邮箱" }).fill("new@example.test");
  await dialog.getByRole("button", { name: "更换邮箱" }).click();
  await expect(dialog.getByRole("status")).toContainText("验证链接已发送至 new@example.test");

  await tabs.getByRole("tab", { name: "偏好" }).click();
  await dialog.getByRole("combobox", { name: "账号菜单显示" }).click();
  const chinese = page.locator(":lang(zh-CN)");
  await expect(page.getByRole("option", { name: "电子邮箱" }).and(chinese)).toBeVisible();
  await page.getByRole("option", { name: "电子邮箱" }).click();
  await expect(dialog.getByRole("button", { name: "保存偏好" })).toBeVisible();

  await tabs.getByRole("tab", { name: "安全" }).click();
  await expect(dialog.getByRole("list", { name: "已关联的登录方式" })).toHaveText("密码");
  await expect(dialog.getByLabel("新密码", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "双重验证" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "添加通行密钥" })).toBeVisible();

  await tabs.getByRole("tab", { name: "设备" }).click();
  const devices = dialog.getByRole("list", { name: "已登录的设备" });
  const currentDevice = devices.getByRole("listitem").filter({ hasText: "当前设备" });
  await expect(currentDevice.getByRole("time")).toContainText("有效期至");
  await expect(dialog.getByText("尚未授权任何应用。")).toBeVisible();
  await devices.getByRole("button", { name: "退出设备 Chrome" }).click();
  await dialog.getByRole("button", { name: "确认退出" }).click();
  await expect(dialog.getByRole("status")).toHaveText("该设备已退出登录。");
  await expect(devices.getByRole("listitem")).toHaveCount(1);

  await tabs.getByRole("tab", { name: "组织" }).click();
  await dialog.getByRole("textbox", { name: "组织名称" }).fill("Test Workspace");
  await expect(dialog.getByRole("textbox", { name: "网址标识" })).toHaveValue("test-workspace");
  await dialog.getByRole("button", { name: "创建组织" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("该网址标识已被使用或格式无效，请换一个。");

  const tab = tabs.getByRole("tab", { name: "键盘快捷键" });
  await expect(tab.and(chinese)).toBeVisible();
  await tab.click();

  const panel = dialog.getByRole("tabpanel", { name: "键盘快捷键" });
  await expect(panel.and(chinese)).toBeVisible();
  const search = panel.getByRole("searchbox", { name: "搜索快捷键" });
  await search.fill("打开个人设置");
  await expect(panel.getByText("打开个人设置", { exact: true })).toBeVisible();
  await expect(panel.getByText("清除任务搜索", { exact: true })).toBeHidden();

  const add = panel.getByRole("button", { name: "为「打开个人设置」添加快捷键" });
  await add.click();
  await expect(add).toHaveAccessibleDescription("按 Esc 取消");
  await add.press("ControlOrMeta+Shift+Comma");
  await expect(panel.getByRole("alert")).toHaveText("此快捷键已分配给当前操作。");
  await add.press("ControlOrMeta+Shift+y");
  await expect(
    panel.getByRole("button", { name: /^移除「打开个人设置」的快捷键 .*Y$/i }),
  ).toBeVisible();

  await search.fill("不存在的快捷键");
  await expect(panel.getByRole("status")).toHaveText("未找到匹配的快捷键。");
  await panel.getByRole("button", { name: "清除搜索" }).click();
  await expect(search).toHaveValue("");
  await expect(panel.getByText("清除任务搜索", { exact: true })).toBeVisible();

  await page.goto(`${localWeb.origin}/settings`);
  const settingsPage = page.getByRole("region", { name: "个人设置" });
  await expect(settingsPage.getByRole("textbox", { name: "显示名称" }).and(chinese)).toBeVisible();
});

test("custom workspace shortcuts survive reload and can be removed or restored", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  await page.setViewportSize(desktop);
  const workbench = `${localWeb.origin}/workbench`;
  const settingsPage = `${localWeb.origin}/settings`;
  const nav = workspace(page);
  const settings = nav.getByRole("link", { name: "Settings", exact: true });
  const tab = page.getByRole("tab", { name: "Keyboard shortcuts" });
  const panel = page.getByRole("tabpanel", { name: "Keyboard shortcuts" });
  const add = panel.getByRole("button", { name: "Add shortcut for Open personal settings" });
  const customBinding = panel.getByRole("button", {
    name: /^Remove .*Y for Open personal settings$/i,
  });
  const defaultKeys = "ControlOrMeta+Shift+Comma";
  const customKeys = "ControlOrMeta+Shift+y";
  await page.goto(workbench);
  await expect(settings.locator("kbd")).toBeVisible();
  const defaultHint = await settings.locator("kbd").innerText();
  const defaultBinding = panel.getByRole("button", {
    name: `Remove ${defaultHint} for Open personal settings`,
    exact: true,
  });

  await settings.click();
  await tab.click();
  await add.click();
  await page.keyboard.press(customKeys);
  await expect(customBinding).toBeVisible();
  await defaultBinding.click();
  await expect(defaultBinding).toHaveCount(0);

  await page.goto(workbench);
  await expect(settings).toHaveAttribute("aria-keyshortcuts", /Y$/i);
  await page.keyboard.press(defaultKeys);
  await expect(page).toHaveURL(workbench);
  await page.keyboard.press(customKeys);
  await expect(page).toHaveURL(settingsPage);

  await tab.click();
  await customBinding.click();
  await expect(customBinding).toHaveCount(0);
  await expect(settings.locator("kbd")).toHaveCount(0);
  await panel.getByRole("button", { name: "Restore defaults for Open personal settings" }).click();
  await expect(defaultBinding).toBeVisible();
  await nav.getByRole("link", { name: "Workbench", exact: true }).click();
  await expect(settings.locator("kbd")).toHaveText(defaultHint);
  await page.keyboard.press(defaultKeys);
  await expect(page).toHaveURL(settingsPage);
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
