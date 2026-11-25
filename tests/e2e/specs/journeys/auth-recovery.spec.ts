import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { authPreload, authSecret, registerAuthStack } from "../../fixtures/auth-stack";
import { availablePorts, healthy, launch, launchBuiltApi, repoRoot } from "../../fixtures/process";

const stack = registerAuthStack();

test("email code, sign-in link, and password recovery work through their Web pages", async ({
  page,
  request,
}) => {
  const path = "/api/v1/admin/settings/email";
  const key = randomUUID();
  expect(await (await stack.firstAdmin.get(path)).json()).toEqual({
    enabled: false,
    from: null,
    hasApiKey: false,
  });
  expect(
    (
      await stack.firstAdmin.put(path, { data: { enabled: true, from: "accounts@example.com" } })
    ).status(),
  ).toBe(400);
  // Manage delivery through the same form an administrator would use; no API restart.
  await page.context().addCookies((await stack.firstAdmin.storageState()).cookies);
  await page.goto(`${stack.origin}/admin/config`);
  const mailForm = page
    .locator("form")
    .filter({ has: page.getByRole("heading", { name: "Email delivery" }) });
  await mailForm.getByLabel("Sender email").fill("accounts@example.com");
  await mailForm.getByLabel("Resend API key").fill(key);
  await mailForm.getByLabel("Enable email delivery").check();
  await mailForm.getByRole("button", { name: "Save changes" }).click();
  await expect(mailForm.getByRole("status")).toHaveText("Changes saved.");
  await expect(mailForm.getByLabel("Resend API key")).toHaveValue("");
  expect(await (await stack.firstAdmin.get(path)).json()).toEqual({
    enabled: true,
    from: "accounts@example.com",
    hasApiKey: true,
  });
  const sql = postgres(stack.database.url, { max: 1 });
  try {
    const [row] = await sql`select value from config_app where key='email_delivery'`;
    expect(row?.value.sealedKey).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain(key);
  } finally {
    await sql.end();
  }
  await page.context().clearCookies();
  const methods = await request.get(`${stack.origin}/api/auth/email-methods`);
  expect(await methods.json()).toEqual({ enabled: true });
  const email = `flows-${randomUUID()}@example.com`;
  const headers = { Origin: stack.origin, "X-Forwarded-For": "198.51.100.86" };
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.87" });
  const signUp = await request.post(`${stack.origin}/api/auth/sign-up/email`, {
    headers,
    data: { email, name: "Mail tester", password: randomUUID() },
  });
  expect(signUp.status(), await signUp.text()).toBe(200);
  const { user: mailAccount } = (await signUp.json()) as { user: { id: string } };
  async function readMessage(subject: string, previousLink?: string) {
    const latest = async () =>
      JSON.parse(await readFile(join(stack.inbox, "last.json"), "utf8")) as {
        to: string;
        text: string;
        subject: string;
      };
    await expect
      .poll(async () => {
        try {
          const m = await latest();
          return (
            m.to === email &&
            m.subject === subject &&
            (!previousLink || !m.text.includes(previousLink))
          );
        } catch {
          return false;
        }
      })
      .toBe(true);
    return (await latest()).text;
  }
  const linkPath = `/api/v1/admin/accounts/${mailAccount.id}/sign-in-links`;
  expect((await request.post(`${stack.origin}${linkPath}`, { headers })).status()).toBe(403);
  expect(
    (
      await stack.firstAdmin.post(linkPath, { headers: { Origin: "https://other.example" } })
    ).status(),
  ).toBe(403);
  await page.context().addCookies((await stack.firstAdmin.storageState()).cookies);
  await page.goto(`${stack.origin}/admin/accounts`);
  await page.getByLabel("Search by name or email").fill(email);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("button", { name: "View account Mail tester", exact: true }).click();
  const accountDetails = page.getByRole("dialog", { name: "Account details" });
  await accountDetails.getByRole("button", { name: "Send sign-in link" }).click();
  await expect(
    accountDetails.getByText(`Send a one-time link to ${email}.`, { exact: false }),
  ).toBeVisible();
  await expect(accountDetails.getByText(/clear the account’s existing password/)).toBeVisible();
  await accountDetails.getByRole("button", { name: "Confirm send" }).click();
  await expect(accountDetails.getByRole("status")).toHaveText("Sign-in link queued for delivery.");
  expect((await stack.firstAdmin.post(linkPath)).status()).toBe(429);

  const audit = await stack.firstAdmin.get("/api/v1/admin/audit-logs", {
    params: { action: "account.sign_in_link_requested" },
  });
  expect(await audit.json()).toMatchObject({
    items: [
      {
        actorName: "First Administrator",
        targetName: "Mail tester",
        event: { action: "account.sign_in_link_requested", targetId: mailAccount.id },
      },
    ],
    nextCursor: null,
  });
  const adminLink = (await readMessage("Sign in to Kipivo")).split("\n")[1]!;
  await page.context().clearCookies();
  await page.goto(adminLink);
  await expect(page).toHaveURL(`${stack.origin}/`);
  expect(await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject(
    {
      id: mailAccount.id,
    },
  );
  await page.context().clearCookies();
  await page.goto(adminLink);
  await expect(page).toHaveURL(/\/magic-link\?error=/);
  expect((await page.request.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(401);

  await page.goto(`${stack.origin}/sign-in?next=/settings`);
  await page.getByRole("link", { name: "Sign in with an email code" }).click();
  await expect(page.getByRole("heading", { name: "Sign in with a code" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("button", { name: "Send sign-in code" }).click();
  const otp = (await readMessage("Your Kipivo sign-in code")).match(/\b\d{6}\b/)![0];
  await page.getByLabel("Sign-in code", { exact: true }).fill(otp);
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page).toHaveURL(`${stack.origin}/settings`);
  await page.context().clearCookies();
  await page.goto(`${stack.origin}/magic-link?next=/settings`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  const magic = (await readMessage("Sign in to Kipivo")).split("\n")[1]!;
  await page.goto(magic);
  await expect(page).toHaveURL(`${stack.origin}/settings`);

  await page.context().clearCookies();
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.88" });
  await page.goto(`${stack.origin}/sign-in?next=/settings`);
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(
    (url) => url.pathname === "/forgot-password" && url.searchParams.get("next") === "/settings",
  );
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文", exact: true }).click();
  await expect(page.getByLabel("邮箱", { exact: true })).toHaveValue(email);
  await page.getByRole("button", { name: "发送登录链接" }).click();
  await expect(page.getByRole("status")).toHaveText(
    `如果 ${email} 已关联账号，请在收件箱中查收登录链接。`,
  );
  const recoveryLink = (await readMessage("Sign in to Kipivo", magic)).split("\n")[1]!;
  await page.goto(recoveryLink);
  await expect(page).toHaveURL(`${stack.origin}/settings`);
  expect(await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject(
    {
      id: mailAccount.id,
    },
  );
  const beforeReset = (await page.context().cookies())
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  await page.goto(recoveryLink);
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === "/forgot-password" &&
      url.searchParams.get("next") === "/settings" &&
      url.searchParams.has("error"),
  );
  await expect(page.getByRole("alert")).toHaveText("此登录链接无效或已过期，请重新申请。");
  await page.getByRole("combobox", { name: "语言" }).click();
  await page.getByRole("option", { name: "English", exact: true }).click();

  await page.goto(`${stack.origin}/forgot-password`);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文", exact: true }).click();
  await expect(page).toHaveTitle("忘记密码？ | Kipivo");
  await expect(page.getByLabel("邮箱", { exact: true })).toHaveValue(email);
  await page.getByRole("button", { name: "发送重设链接" }).click();
  const sent = page.getByRole("status");
  await expect(sent).toHaveText(`如果 ${email} 已关联账号，请在收件箱中查收链接。`);
  await page.getByRole("combobox", { name: "语言" }).click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(sent).toHaveText(`If an account exists for ${email}, check your inbox for a link.`);
  await expect(page.getByRole("button", { name: "Request another link" })).toBeVisible();
  const reset = (await readMessage("Reset your Kipivo password")).split("\n")[1]!;
  const newPassword = randomUUID();
  await page.goto(reset);
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  const mismatch = randomUUID();
  await page.getByLabel("Confirm new password").fill(mismatch);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByRole("alert")).toHaveText("The passwords do not match.");
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "简体中文", exact: true }).click();
  await expect(page).toHaveTitle("重设密码 | Kipivo");
  await expect(page.getByRole("alert")).toHaveText("两次输入的密码不一致。");
  await expect(page.getByLabel("新密码", { exact: true })).toHaveValue(newPassword);
  const confirm = page.getByLabel("确认新密码", { exact: true });
  await expect(confirm).toHaveValue(mismatch);
  await expect(page).toHaveURL(`${stack.origin}/reset-password`);
  await confirm.fill(newPassword);
  await page.getByRole("button", { name: "更新密码" }).click();
  await expect(page.getByRole("heading", { name: "密码已更新" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("请使用新密码登录。");
  await page.getByRole("combobox", { name: "语言" }).click();
  await page.getByRole("option", { name: "English", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible();
  expect(
    (
      await request.get(`${stack.origin}/api/v1/accounts/me`, { headers: { Cookie: beforeReset } })
    ).status(),
  ).toBe(401);
  expect(
    (
      await request.post(`${stack.origin}/api/auth/sign-in/email`, {
        headers,
        data: { email, password: newPassword },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.post(`${stack.origin}/api/auth/reset-password`, {
        headers,
        data: { token: new URL(reset).hash.slice(1), newPassword: randomUUID() },
      })
    ).ok(),
  ).toBe(false);
  expect((await request.get(`${stack.origin}${path}`)).status()).toBe(403);
  expect(
    (
      await request.put(`${stack.origin}${path}`, { headers, data: { from: null, enabled: false } })
    ).status(),
  ).toBe(403);
  const disabled = await stack.firstAdmin.put(path, {
    data: { from: "accounts@example.com", enabled: false },
  });
  expect(await disabled.json()).toMatchObject({ enabled: false, hasApiKey: true });
  expect(await (await request.get(`${stack.origin}/api/auth/email-methods`)).json()).toEqual({
    enabled: false,
  });
  await page.goto(`${stack.origin}/forgot-password`);
  await expect(page.getByRole("status")).toHaveText(
    "Email delivery is unavailable. Use password sign-in or contact your administrator.",
  );
  await expect(page.getByRole("button", { name: "Send sign-in link" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send reset link" })).toHaveCount(0);
  expect(
    (
      await request.post(`${stack.origin}/api/auth/sign-in/magic-link`, {
        headers,
        data: { email },
      })
    ).status(),
  ).toBe(503);
  const cleared = await stack.firstAdmin.put(path, {
    data: { enabled: false, from: null, apiKey: null },
  });
  expect(await cleared.json()).toEqual({ enabled: false, from: null, hasApiKey: false });
});

test("email registration requires server-verified Turnstile and refreshes a rejected widget", async ({
  page,
  request,
}) => {
  const [upstreamPort, webPort] = await availablePorts(2);
  const webOrigin = `http://127.0.0.1:${webPort}`;
  const upstream = `http://127.0.0.1:${upstreamPort}`;
  const server = launchBuiltApi(
    upstreamPort,
    {
      DATABASE_URL: stack.database.url,
      AUTH_URL: webOrigin,
      AUTH_SECRET: authSecret,
      API_TRUST_PROXY: "true",
      TURNSTILE_SITE_KEY: "site-key-for-e2e",
      TURNSTILE_SECRET_KEY: "secret-key-for-e2e",
    },
    authPreload,
  );
  let frontend: ReturnType<typeof launch> | undefined;
  try {
    await server.waitFor(async () => (await fetch(`${upstream}/readyz`)).ok);
    frontend = launch([".output/server/index.mjs"], join(repoRoot, "apps/web"), {
      PORT: String(webPort),
      HOST: "127.0.0.1",
      API_ORIGIN: upstream,
    });
    await frontend.waitFor(() => healthy(webOrigin));

    const methods = await request.get(`${webOrigin}/api/auth/registration-methods`);
    expect(await methods.json()).toEqual({
      turnstile: { siteKey: "site-key-for-e2e", action: "sign_up" },
    });
    const data = {
      name: "Turnstile E2E",
      email: `turnstile-${randomUUID()}@example.com`,
      password: "kipivo-test-password-123",
    };
    const rejectedTokens = [
      ["", 400],
      ["wrong-action", 403],
      ["wrong-host", 403],
      ["service-error", 500],
    ] as const;
    for (const [index, [token, status]] of rejectedTokens.entries()) {
      const response = await request.post(`${upstream}/api/auth/sign-up/email`, {
        data,
        headers: {
          Origin: webOrigin,
          "X-Forwarded-For": `198.51.100.${index + 10}`,
          ...(token ? { "X-Captcha-Response": token } : {}),
        },
      });
      expect(response.status()).toBe(status);
    }

    const turnstileScript = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    await page.route(turnstileScript, (route) =>
      route.fulfill({
        contentType: "application/javascript",
        body: `
          let attempt = 0;
          window.turnstile = {
            render(container, options) {
              const widget = document.createElement("button");
              widget.id = "test-turnstile";
              widget.type = "button";
              widget.lang = options.language;
              widget.textContent = "Complete security check";
              widget.onclick = () => options.callback(attempt++ === 0 ? "rejected-token" : "valid-token");
              container.append(widget);
              return widget.id;
            },
            remove(id) { document.getElementById(id)?.remove(); },
          };
        `,
      }),
    );
    await page.route(turnstileScript, (route) => route.abort(), { times: 1 });
    let configRequests = 0;
    page.on("request", (request) => {
      if (request.url() === `${webOrigin}/api/auth/registration-methods`) configRequests++;
    });
    await page.goto(`${webOrigin}/sign-up`);
    await page.getByLabel("Name", { exact: true }).fill(data.name);
    await page.getByLabel("Email", { exact: true }).fill(data.email);
    await page.getByLabel("Password", { exact: true }).fill(data.password);
    const submit = page.locator('form button[type="submit"]');
    const widget = page.getByRole("button", { name: "Complete security check" });
    await expect(submit).toBeDisabled();
    await expect(page.getByRole("alert")).toHaveText("Could not load the security check.");
    await page.getByRole("button", { name: "Retry security check" }).click();
    await expect(widget).toHaveAttribute("lang", "en");
    await widget.click();
    await submit.click();
    await expect(page.getByRole("alert")).toContainText("Security verification failed.");
    await expect(submit).toBeDisabled();
    await widget.click();
    await expect(submit).toBeEnabled();
    const requestsBeforeLanguageChange = configRequests;
    await page.getByRole("combobox", { name: "Language" }).click();
    await page.getByRole("option", { name: "简体中文", exact: true }).click();
    await expect(widget).toHaveAttribute("lang", "zh-cn");
    await expect(submit).toBeDisabled();
    expect(configRequests).toBe(requestsBeforeLanguageChange);
    await widget.click();
    await submit.click();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`${webOrigin}/api/auth/get-session`)).json())?.user.email,
      )
      .toBe(data.email);
  } finally {
    await frontend?.stop();
    await server.stop();
  }
});
