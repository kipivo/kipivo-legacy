import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { nativeProof, registerAuthStack } from "../../fixtures/auth-stack";

const stack = registerAuthStack();

test("native authorization requires Web consent and exchanges a client-bound proof once", async ({
  page,
  request,
}) => {
  const { verifier, challenge } = nativeProof();
  const flow = {
    client_id: "expo",
    state: randomUUID(),
    code_challenge: challenge,
    code_challenge_method: "S256",
  };
  const email = `mobile-${randomUUID()}@example.com`;
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": "198.51.100.73" });
  await page.goto(`${stack.origin}/authorize?${new URLSearchParams(flow)}`);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Mobile tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  const authorize = page.waitForResponse((response) =>
    response.url().endsWith("/api/auth/native/authorize"),
  );
  await page.getByRole("button", { name: "Authorize app" }).click();
  const response = await authorize;
  expect(response.status(), await response.text()).toBe(200);
  const callback = new URL((await response.json()).callback);
  expect(`${callback.protocol}//${callback.host}${callback.pathname}`).toBe(
    "kipivo://auth/callback",
  );
  expect([...callback.searchParams.keys()].sort()).toEqual(["code", "state"]);
  expect(callback.searchParams.get("state")).toBe(flow.state);
  const exchange = (data: Record<string, string>, headers?: Record<string, string>) =>
    request.post(`${stack.origin}/api/auth/native/exchange`, { data, headers });
  const body = {
    client_id: "expo",
    code: callback.searchParams.get("code")!,
    code_verifier: verifier,
  };
  expect((await exchange(body, { Origin: stack.origin })).status()).toBe(403);
  expect((await exchange({ ...body, client_id: "desktop" })).status()).toBe(400);
  expect((await exchange({ ...body, code_verifier: nativeProof().verifier })).status()).toBe(400);
  const results = await Promise.all([exchange(body), exchange(body)]);
  expect(results.map((r) => r.status()).sort()).toEqual([200, 400]);
  expect(await (await request.get(`${stack.origin}/api/v1/accounts/me`)).json()).toMatchObject({
    email,
  });
  expect(
    (
      await request.post(`${stack.origin}/api/auth/sign-out`, {
        data: {},
        headers: { Origin: stack.origin },
      })
    ).status(),
  ).toBe(200);
  expect((await request.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(401);
  expect((await page.request.get(`${stack.origin}/api/v1/accounts/me`)).status()).toBe(200);
});
