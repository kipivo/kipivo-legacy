import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { nativeProof, registerAuthStack } from "../../fixtures/auth-stack";

const stack = registerAuthStack();

test.describe("password authentication language", () => {
  test.use({ locale: "zh-CN" });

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
