import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { authSecret, nativeProof, registerAuthStack } from "../../fixtures/auth-stack";
import { createTestDatabase } from "../../fixtures/database";
import { availablePorts, healthy, launch, launchBuiltApi, repoRoot } from "../../fixtures/process";

const stack = registerAuthStack();

test.describe("password authentication language", () => {
  test.use({ locale: "zh-CN" });

  test("an old homepage guide bookmark opens the public guide in the visitor's language", async ({
    page,
  }) => {
    await page.goto(stack.origin + "/?from=bookmark#workspace-guide");
    await expect(page).toHaveURL(stack.origin + "/docs/zh-CN/workspace-guide?from=bookmark");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("工作区指南");
  });

  test("a legacy design guide bookmark scrolls to the corresponding English section", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`${stack.origin}/design-guide?from=bookmark#motion-heading`);
    await expect(page).toHaveURL(`${stack.origin}/docs/design-guide?from=bookmark#motion-heading`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Design guide");
    await expect(
      page.getByRole("main").getByRole("radio", { name: "Dark", exact: true }),
    ).toBeEnabled();
    await expect(page.locator("#motion-heading")).toBeInViewport();
  });

  for (const width of [390, 1280]) {
    test(`home language switch shares the sign-in preference at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(stack.origin);
      const description = page.locator('meta[name="description"]');
      await expect(page).toHaveTitle("Kipivo — 从灵感到完成。");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("从灵感到完成。");
      await expect(description).toHaveAttribute(
        "content",
        "用看板规划任务，在本地运行检查，用日志定位问题。",
      );
      await page.getByRole("button", { name: "失败的检查" }).click();
      const openMenu = page.getByRole("button", { name: "打开导航" });
      const inDrawer = await openMenu.isVisible();
      if (inDrawer) await openMenu.click();
      await page.getByRole("combobox", { name: "语言" }).click();
      await page.getByRole("option", { name: "English", exact: true }).click();
      if (inDrawer) await page.getByRole("button", { name: "Close navigation" }).click();
      await expect(page).toHaveTitle("Kipivo — From spark to done.");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("From spark to done.");
      await expect(description).toHaveAttribute(
        "content",
        "Plan tasks on your board, run checks locally, and find failures in the logs.",
      );
      await expect(page.getByRole("button", { name: "Failing check" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await page.getByRole("link", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to Kipivo");
    });
  }

  test("isolates concurrent SSR languages without JavaScript", async ({ browser }) => {
    const [browserDefault, explicit] = await Promise.all(
      [0, 1].map(() => browser.newContext({ locale: "zh-CN", javaScriptEnabled: false })),
    );
    try {
      await explicit.addCookies([{ name: "locale", value: "en", url: stack.origin }]);
      await Promise.all(
        (
          [
            [browserDefault, "zh-CN", "登录 Kipivo", "邮箱", "登录 | Kipivo"],
            [explicit, "en", "Sign in to Kipivo", "Email", "Sign in | Kipivo"],
          ] as const
        ).map(async ([context, lang, heading, label, title]) => {
          const page = await context.newPage();
          const response = await page.goto(`${stack.origin}/sign-in`);
          expect(response?.headers()["cache-control"]).toContain("no-store");
          await expect(page.locator("html")).toHaveAttribute("lang", lang);
          await expect(page).toHaveTitle(title);
          await expect(page.getByRole("heading", { name: heading })).toBeVisible();
          await expect(page.getByLabel(label, { exact: true })).toBeVisible();
        }),
      );
    } finally {
      await Promise.all([browserDefault.close(), explicit.close()]);
    }
  });

  test("changes sign-in language in place and shares the preference with registration", async ({
    page,
    context,
  }) => {
    await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.216" });
    const url = `${stack.origin}/sign-in?next=/workbench`;
    const email = `locale-${randomUUID()}@example.com`;
    await page.goto(url);
    await page.getByLabel("邮箱", { exact: true }).fill(email);
    await page.getByLabel("密码", { exact: true }).fill("not-a-real-password");
    await page.getByRole("button", { name: "显示密码" }).click();
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByText("邮箱或密码不正确。")).toBeVisible();
    await page.getByRole("combobox", { name: "语言" }).click();
    await page.getByRole("option", { name: "English", exact: true }).click();
    await expect(page).toHaveTitle("Sign in | Kipivo");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByText("The email or password is incorrect.")).toBeVisible();
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(email);
    const password = page.getByLabel("Password", { exact: true });
    await expect(password).toHaveValue("not-a-real-password");
    await expect(password).toHaveAttribute("type", "text");
    await expect(page).toHaveURL(url);
    await page.reload();
    await expect(page.getByRole("combobox", { name: "Language" })).toContainText("English");
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "简体中文", exact: true }).click();
    await expect(page).toHaveTitle("登录 | Kipivo");
    await expect(page.getByRole("combobox", { name: "语言" })).toContainText("简体中文");
    expect((await context.cookies(stack.origin)).find((c) => c.name === "locale")?.value).toBe(
      "zh-CN",
    );
    await page.getByRole("link", { name: "创建账号" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await expect(page).toHaveTitle("创建账号 | Kipivo");
    await expect(page.getByRole("heading", { name: "创建你的账号" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "语言" })).toContainText("简体中文");
    await page.goBack();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await expect(page).toHaveURL(url);
  });

  test("switches registration language while keeping input, visibility and errors", async ({
    page,
  }) => {
    const email = "registration@example.com";
    const password = randomUUID();
    await page.goto(`${stack.origin}/sign-up?next=/workbench`);
    await page.getByLabel("姓名", { exact: true }).fill("   ");
    await page.getByLabel("邮箱", { exact: true }).fill(email);
    await page.getByLabel("密码", { exact: true }).fill(password);
    await page.getByRole("button", { name: "显示密码" }).click();
    await page.getByRole("button", { name: "创建账号", exact: true }).click();
    await expect(page.getByLabel("姓名", { exact: true })).toHaveAccessibleDescription(
      "请输入姓名。",
    );
    await expect(page.getByText("请输入姓名。", { exact: true })).toBeVisible();

    await page.getByRole("combobox", { name: "语言" }).click();
    await page.getByRole("option", { name: "English", exact: true }).click();
    await expect(page).toHaveTitle("Create an account | Kipivo");
    await expect(page.getByLabel("Name", { exact: true })).toHaveAccessibleDescription(
      "Enter your name.",
    );
    await expect(page.getByText("Enter your name.", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("   ");
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(email);
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue(password);
    await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute("type", "text");

    let pendingDuplicate: Promise<void> | undefined;
    await page.route("**/api/auth/sign-up/email", async (route) => {
      await pendingDuplicate;
      await route.fulfill({
        status: 422,
        json: { code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL" },
      });
    });
    await page.getByLabel("Name", { exact: true }).fill("Registration User");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    const error = page.getByRole("alert");
    await expect(error).toHaveText(
      "This email is already registered. Sign in or use a different email.",
    );
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "简体中文", exact: true }).click();
    await expect(error).toHaveText("此邮箱已注册，请登录或使用其他邮箱。");
    const emailField = page.getByLabel("邮箱", { exact: true });
    await emailField.fill("updated@example.com");
    await expect(error).toHaveCount(0);

    let releaseDuplicate!: () => void;
    pendingDuplicate = new Promise<void>((resolve) => {
      releaseDuplicate = resolve;
    });
    const submit = page.getByRole("button", { name: "创建账号", exact: true });
    try {
      await Promise.all([page.waitForRequest("**/api/auth/sign-up/email"), submit.click()]);
      await emailField.fill("latest@example.com");
    } finally {
      releaseDuplicate();
    }
    await expect(submit).toBeEnabled();
    await expect(error).toHaveCount(0);

    await page.getByRole("link", { name: "登录", exact: true }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/workbench",
    );
    await expect(page).toHaveTitle("登录 | Kipivo");
  });

  test("localizes a missing reset link and keeps a recovery error across languages", async ({
    page,
  }) => {
    await page.route("**/api/auth/email-methods", (route) =>
      route.fulfill({ json: { enabled: true } }),
    );
    await page.route("**/api/auth/request-password-reset", (route) =>
      route.fulfill({ status: 429 }),
    );
    await page.goto(`${stack.origin}/reset-password`);
    await expect(page).toHaveTitle("重设密码 | Kipivo");
    await expect(page.getByRole("alert")).toHaveText("请打开邮件中的密码重设链接，或申请新链接。");
    await page.getByRole("link", { name: "申请新的重设链接" }).click();
    await expect(page).toHaveTitle("忘记密码？ | Kipivo");
    const email = "recovery@example.com";
    await page.getByLabel("邮箱", { exact: true }).fill(email);
    await page.getByRole("button", { name: "发送重设链接" }).click();
    await expect(page.getByRole("alert")).toHaveText("尝试次数过多，请稍后再试。");

    await page.getByRole("combobox", { name: "语言" }).click();
    await page.getByRole("option", { name: "English", exact: true }).click();
    await expect(page).toHaveTitle("Forgot your password? | Kipivo");
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue(email);
    await expect(page.getByRole("alert")).toHaveText(
      "Too many attempts. Wait a moment and try again.",
    );
    await expect(page.getByRole("link", { name: "Back to sign in" })).toBeVisible();
  });

  test("switches language in place without a server round-trip", async ({ page, context }) => {
    await page.goto(`${stack.origin}/sign-in`);
    const input = page.getByLabel("邮箱", { exact: true });
    await input.fill("reader@example.com");
    const language = page.getByRole("combobox", { name: "语言" });
    await language.press("Enter");
    await expect(page.getByRole("option")).toHaveCount(2);
    await expect(page.getByRole("option", { name: "简体中文", selected: true })).toBeVisible();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect(page).toHaveTitle("Sign in | Kipivo");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByLabel("Email", { exact: true })).toHaveValue("reader@example.com");
    await expect(page).toHaveURL(`${stack.origin}/sign-in`);
    await expect(page.getByRole("combobox", { name: "Language" })).toContainText("English");
    const cookies = await context.cookies(stack.origin);
    expect(cookies.find((value) => value.name === "locale")?.value).toBe("en");
  });

  test("honors the saved language with a legacy browser-language marker", async ({
    page,
    context,
  }) => {
    await context.addCookies([
      { name: "locale", value: "en", url: stack.origin },
      { name: "locale-auto", value: "1", url: stack.origin },
    ]);
    await page.goto(`${stack.origin}/sign-in`);
    await expect(page).toHaveTitle("Sign in | Kipivo");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("combobox", { name: "Language" })).toContainText("English");
    expect((await context.cookies(stack.origin)).find((c) => c.name === "locale")?.value).toBe(
      "en",
    );
  });

  test("keeps the device authorization request on language changes", async ({ page }) => {
    const flow = {
      client_id: "expo",
      state: randomUUID(),
      code_challenge: nativeProof().challenge,
      code_challenge_method: "S256",
    };
    await page.goto(`${stack.origin}/authorize?${new URLSearchParams(flow)}`);
    await expect(page.getByText("登录以继续授权你的设备。")).toBeVisible();
    const url = page.url();
    await page.getByRole("combobox", { name: "语言" }).click();
    await page.getByRole("option", { name: "English", exact: true }).click();
    await expect(page.getByText("Sign in to continue authorizing your device.")).toBeVisible();
    await expect(page).toHaveURL(url);
  });
});

function observeCatalogTraffic(page: Page) {
  const responses: { url: string; type: string; method: string; body: string }[] = [];
  const reads: Promise<void>[] = [];
  page.on("response", (response) => {
    const request = response.request();
    const type = request.resourceType();
    if (["document", "script", "fetch", "xhr"].includes(type)) {
      reads.push(
        response.text().then((body) => {
          responses.push({ url: response.url(), type, method: request.method(), body });
        }),
      );
    }
  });
  return {
    records: responses,
    async settle() {
      await page.waitForLoadState("networkidle");
      await Promise.all(reads);
    },
  };
}

test("loads native authorization code only when a device requests authorization", async ({
  page,
}) => {
  const assets = join(repoRoot, "apps/web/.output/public/assets");
  const scripts = (await readdir(assets)).filter((file) => file.endsWith(".js"));
  const nativeScripts = new Set<string>();
  await Promise.all(
    scripts.map(async (file) => {
      const script = await readFile(join(assets, file), "utf8");
      if (script.includes("kipivo-desktop://auth/callback")) nativeScripts.add(`/assets/${file}`);
    }),
  );
  expect(nativeScripts.size).toBeGreaterThan(0);

  // Match requests to built files so navigation cannot discard response bodies under test.
  const requested = new Set<string>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === stack.origin && nativeScripts.has(url.pathname)) requested.add(url.pathname);
  });

  await page.goto(stack.origin);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("From spark to done.");
  await page.waitForLoadState("networkidle");
  expect(requested.size).toBe(0);

  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to Kipivo");
  expect(requested.size).toBe(0);

  const query = new URLSearchParams({
    client_id: "expo",
    state: randomUUID(),
    code_challenge: nativeProof().challenge,
    code_challenge_method: "S256",
  });
  await page.goto(`${stack.origin}/authorize?${query}`);
  await expect(page.getByText("Sign in to continue authorizing your device.")).toBeVisible();
  await expect.poll(() => requested.size).toBeGreaterThan(0);
});

for (const locale of ["en", "zh-CN"] as const) {
  test(`production sign-in renders ${locale} without loading other screens`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ locale });
    const page = await context.newPage();
    const { records, settle } = observeCatalogTraffic(page);
    try {
      await page.goto(`${stack.origin}/sign-in`);
      await expect(
        page.getByRole("heading", { name: locale === "en" ? "Sign in to Kipivo" : "登录 Kipivo" }),
      ).toBeVisible();
      await settle();
      const initial = records.slice();
      const html = initial.find((record) => record.type === "document")!.body;
      // The server resolves the request locale before React renders the document.
      expect(html).toContain(locale === "en" ? "Sign in to Kipivo" : "登录 Kipivo");
      expect(html).not.toContain(locale === "en" ? "登录 Kipivo" : "Sign in to Kipivo");
      expect(initial.filter((record) => record.url.includes("/_serverFn/"))).toEqual([]);
      const scripts = initial.filter((record) => record.type === "script");
      expect(scripts.length).toBeGreaterThan(0);
      // Compiled messages inline every locale and the route heads are eager, so assert
      // page-body boundaries instead: sign-up and setup copy stay in their own chunks.
      for (const record of scripts) {
        expect(record.body, record.url).not.toContain("Create your account");
        expect(record.body, record.url).not.toContain("Create the first administrator account.");
      }
      const offset = records.length;
      await page.getByRole("combobox").click();
      await page.getByRole("option", { name: locale === "en" ? "简体中文" : "English" }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", locale === "en" ? "zh-CN" : "en");
      // The route title updates after the language change reruns beforeLoad.
      await expect(page).toHaveTitle(locale === "en" ? "登录 | Kipivo" : "Sign in | Kipivo");
      await settle();
      expect(records.slice(offset).filter((record) => record.url.includes("/_serverFn/"))).toEqual(
        [],
      );
      const registrationOffset = records.length;
      const registrationResponse = await page.goto(`${stack.origin}/sign-up`);
      const registrationHeading = locale === "en" ? "创建你的账号" : "Create your account";
      await expect(page.getByRole("heading", { name: registrationHeading })).toBeVisible();
      // Registration follows the saved locale, so the HTML must not be cached.
      expect(registrationResponse?.headers()["cache-control"]).toContain("no-store");
      await settle();
      expect(
        records.slice(registrationOffset).filter((record) => record.url.includes("/_serverFn/")),
      ).toEqual([]);
      const registration = records.filter((record) => record.type === "document").at(-1)!.body;
      expect(registration).toContain(registrationHeading);
      expect(registration).not.toContain("登录 Kipivo");
      expect(registration).not.toContain("Enter your account email and password to continue.");
      // The SDK's optional common catalogs are not part of either auth screen.
      for (const { body, url } of records) {
        expect(body, url).not.toContain("Search projects, sessions and pages…");
        expect(body, url).not.toContain("搜索项目、会话和页面…");
      }
    } finally {
      await context.close();
    }
  });
}

test("production setup ships only field messages without hydration refetch", async ({
  browser,
}) => {
  const isolated = await createTestDatabase();
  const [apiPort, setupPort] = await availablePorts(2);
  const apiOrigin = `http://127.0.0.1:${apiPort}`;
  const setupOrigin = `http://127.0.0.1:${setupPort}`;
  const server = launchBuiltApi(apiPort, {
    DATABASE_URL: isolated.url,
    DB_MIGRATE_ON_START: "true",
    AUTH_URL: setupOrigin,
    AUTH_SECRET: authSecret,
  });
  let frontend: ReturnType<typeof launch> | undefined;
  const context = await browser.newContext({ locale: "zh-CN" });
  try {
    await server.waitFor(
      async () => (await fetch(`${apiOrigin}/readyz`, { signal: AbortSignal.timeout(2000) })).ok,
    );
    frontend = launch([".output/server/index.mjs"], join(repoRoot, "apps/web"), {
      PORT: String(setupPort),
      HOST: "127.0.0.1",
      API_ORIGIN: apiOrigin,
    });
    await frontend.waitFor(() => healthy(setupOrigin));
    const page = await context.newPage();
    const { records, settle } = observeCatalogTraffic(page);
    await page.goto(`${setupOrigin}/setup`);
    await expect(page.getByRole("heading", { name: "Administrator setup" })).toBeVisible();
    await expect(page.getByText("Create the first administrator account.")).toBeVisible();
    await page.getByLabel("邮箱", { exact: true }).fill("installer@example.com");
    await settle();
    expect(records.filter((record) => record.url.includes("/_serverFn/"))).toEqual([]);
    const html = records.find((record) => record.type === "document")!.body;
    // Page copy is English-only; the shared credential fields follow the browser language.
    expect(html).toContain("Administrator setup");
    expect(html).toContain("邮箱");
    for (const record of records) {
      expect(record.body, record.url).not.toContain("登录 Kipivo");
      expect(record.body, record.url).not.toContain(
        "Enter your account email and password to continue.",
      );
    }
  } finally {
    await context.close();
    await frontend?.stop();
    await server.stop();
    await isolated.drop();
  }
});

test("shared Docs links preserve the Web preference and choosing a language updates it", async ({
  page,
  context,
}) => {
  const sidebar = page.locator("#nd-sidebar");
  await context.addCookies([{ name: "locale", value: "en", url: stack.origin }]);
  await page.goto(`${stack.origin}/docs/zh-CN/quickstart?from=preview`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("快速开始");
  await expect(sidebar.getByRole("link", { name: "快速开始", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const overview = sidebar.getByRole("link", { name: "概览", exact: true });
  await expect(overview).toHaveAttribute("href", "/docs/zh-CN");
  await expect(overview).not.toHaveAttribute("aria-current", "page");
  await overview.click();
  await expect(page).toHaveURL(`${stack.origin}/docs/zh-CN`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("概览");
  await expect(overview).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Kipivo", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("From spark to done.");
  expect((await context.cookies(stack.origin)).find((c) => c.name === "locale")?.value).toBe("en");

  await page.goto(`${stack.origin}/docs/quickstart`);
  await expect(sidebar.getByRole("link", { name: "Overview", exact: true })).toHaveAttribute(
    "href",
    "/docs",
  );
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文" }).click();
  await expect(page).toHaveTitle("快速开始 | Kipivo Docs");
  await page.getByRole("link", { name: "Kipivo", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("从灵感到完成。");
  const cookies = await context.cookies(stack.origin);
  expect(cookies.find((c) => c.name === "locale")?.value).toBe("zh-CN");
});

test("sign-in keeps keyboard focus while a rejected request is pending and after it fails", async ({
  page,
}) => {
  let reject!: () => void;
  const pending = new Promise<void>((resolve) => {
    reject = resolve;
  });
  let attempts = 0;
  await page.route("**/api/auth/sign-in/email", async (route) => {
    attempts++;
    await pending;
    await route.fulfill({ status: 401, json: { message: "Invalid credentials" } });
  });
  await page.goto(`${stack.origin}/sign-in`);
  await page.getByLabel("Email", { exact: true }).fill("keyboard@example.test");
  await page.getByLabel("Password", { exact: true }).fill("keyboard-password");
  const submit = page.locator('form button[type="submit"]');
  await expect(submit).toBeEnabled();
  try {
    await submit.press("Enter");
    await expect.poll(() => attempts).toBe(1);
    await expect(submit).toBeFocused();
    await page.keyboard.press("Enter");
  } finally {
    reject();
  }
  await expect(page.getByRole("alert")).toContainText("The email or password is incorrect.");
  await expect(submit).toBeEnabled();
  await expect(submit).toBeFocused();
  expect(attempts).toBe(1);
});

test("sign-up focuses the first invalid field and localizes validation errors", async ({
  page,
}) => {
  await page.goto(`${stack.origin}/sign-up`);
  const name = page.getByLabel("Name", { exact: true });
  const email = page.locator('input[name="email"]');
  const password = page.locator('input[name="password"]');
  await name.fill("   ");
  await email.fill("keyboard@example.test");
  await password.fill("keyboard-password");
  const submit = page.getByRole("button", { name: "Create account", exact: true });
  await expect(submit).toBeEnabled();
  await submit.press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription("Enter your name.");
  await name.fill("Keyboard User");
  await expect(name).not.toHaveAttribute("aria-invalid");
  await expect(page.getByText("Enter your name.")).toHaveCount(0);

  await email.clear();
  await password.clear();
  await submit.press("Enter");
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription("Enter your email address.");
  await expect(password).toHaveAccessibleDescription("Enter your password.");

  await email.fill("invalid");
  await password.fill("short");
  await expect(email).toHaveAccessibleDescription("Enter a valid email address.");
  await expect(password).toHaveAttribute("aria-invalid", "true");
  await expect(password).toHaveAccessibleDescription("Use at least 12 characters.");

  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文", exact: true }).click();
  await expect(email).toHaveAccessibleDescription("请输入有效的邮箱地址。");
  await expect(password).toHaveAccessibleDescription("至少使用 12 个字符。");
  await email.fill("keyboard@example.test");
  await password.fill("keyboard-password");
  await expect(email).not.toHaveAttribute("aria-invalid");
  await expect(password).not.toHaveAttribute("aria-invalid");
});
