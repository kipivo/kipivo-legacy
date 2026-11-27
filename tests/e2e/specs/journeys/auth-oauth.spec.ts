import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { githubWebhookSecret, registerAuthStack } from "../../fixtures/auth-stack";

const stack = registerAuthStack();

test("Google returns to the requested page with a member session", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(URL, "parse");
  });
  // Exercise two attempts without sharing one test client's rate-limit bucket.
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.75" });
  let cancel = true;
  await page.route("https://accounts.google.com/o/oauth2/v2/auth?**", async (route) => {
    const { searchParams } = new URL(route.request().url());
    const callback = new URL(searchParams.get("redirect_uri")!);
    expect(callback.href).toBe(`${stack.origin}/api/auth/callback/google`);
    expect(searchParams.get("client_id")).toBe("test-google");
    expect(searchParams.get("code_challenge_method")).toBe("S256");
    callback.searchParams.set("state", searchParams.get("state")!);
    callback.searchParams.set(cancel ? "error" : "code", cancel ? "access_denied" : "test-code");
    await route.fulfill({ status: 302, headers: { location: callback.href } });
  });

  await page.goto(`${stack.origin}/sign-in?next=/settings`);
  expect(await page.evaluate(() => typeof URL.parse)).toBe("undefined");
  const button = page.getByRole("button", { name: "Continue with Google" });
  await button.click();
  await expect(page.getByRole("alert")).toContainText("Authorization was canceled");
  await expect(page).toHaveURL(
    (url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/settings",
  );
  cancel = false;
  await button.click();
  await expect(page).toHaveURL(`${stack.origin}/settings`);
  expect(await (await page.request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject(
    {
      email: "google-oauth@example.com",
      role: "member",
    },
  );
});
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
