import { expect, type Page } from "@playwright/test";
import { test } from "../../fixtures/local-runs";

// Install before navigation so the first poll and every subsequent timer use the same clock.
async function openRuns(page: Page, origin: string) {
  await page.clock.install({ time: "2025-01-01T00:00:00Z" });
  await page.clock.pauseAt("2025-01-01T00:01:00Z");
  await page.goto(`${origin}/runs`);
}

test("run history offers the next action as a runner goes from offline to connected", async ({
  page,
  localWeb,
}) => {
  let connected = false;
  await page.route("**/api/local/runs", (route) =>
    route.fulfill(
      connected ? { json: [] } : { status: 503, json: { error: "Local runner unavailable." } },
    ),
  );
  await openRuns(page, localWeb.origin);
  await expect(page.getByRole("heading", { name: "Connect your local runner" })).toBeVisible();
  await expect(page.getByText("bun run kpdev runner serve", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Run details" })).toBeHidden();
  connected = true;
  await page.clock.fastForward(1000);
  await expect(page.getByRole("heading", { name: "Run your first check" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Run checks" })).toBeEnabled();
  await expect(page.getByText("bun run kpdev runner serve", { exact: true })).toBeHidden();
});

test("CLI submission is visible in Web and survives restarting the runner", async ({
  page,
  localWeb,
  runs,
}) => {
  const response = await page.request.get(`${runs.runnerOrigin()}/v1/runs`);
  expect(response.status()).toBe(401);

  const id = (await runs.cli("run", "check")).trim();
  await expect.poll(() => runs.cli("logs", id)).toContain("fixture check started");
  await openRuns(page, localWeb.origin);
  const details = page.getByRole("region", { name: "Run details" });
  await expect(details).toContainText(id);
  await expect(details.getByRole("status")).toHaveText("Running");
  await expect(details.getByRole("log")).toContainText("fixture check started");
  await expect(page.getByRole("button", { name: "Run checks" })).toBeDisabled();

  const submit = (origin: string) =>
    page.request.post(`${localWeb.origin}/api/local/runs`, {
      headers: { Origin: origin },
      data: { kind: "check" },
    });
  expect((await submit("https://example.test")).status()).toBe(403);
  expect((await submit(localWeb.origin)).status()).toBe(409);

  await runs.finish(0);
  await expect.poll(async () => JSON.parse(await runs.cli("status", id)).status).toBe("succeeded");
  await expect(details.getByRole("status")).toHaveText("Running");
  await page.clock.fastForward(1000);
  await expect(details.getByRole("status")).toHaveText("Passed");
  await expect(details.getByRole("log")).toContainText("fixture check finished");
  await runs.restart();
  await page.reload();
  await expect(details).toContainText(id);
  await expect(details.getByRole("log")).toContainText("fixture stderr");
  expect(JSON.parse(await runs.cli("status", id))).toMatchObject({
    status: "succeeded",
    exitCode: 0,
  });
});

test("a Web submission reports its failure to the CLI", async ({ page, localWeb, runs }) => {
  await openRuns(page, localWeb.origin);
  await page.getByRole("button", { name: "Run checks" }).click();
  const details = page.getByRole("region", { name: "Run details" });
  await expect(details.getByRole("log")).toBeVisible();
  const id = (
    await page.getByRole("region", { name: "Run history" }).locator("code").innerText()
  ).trim();
  await runs.finish(7);
  await expect
    .poll(async () => JSON.parse(await runs.cli("status", id)))
    .toMatchObject({ status: "failed", exitCode: 7 });
  await page.clock.fastForward(1000);
  await expect(details.getByRole("status")).toHaveText("Failed");
  await expect(details.locator("dt").filter({ hasText: "Exit code" }).locator("+ dd")).toHaveText(
    "7",
  );
  expect(await runs.cli("logs", id)).toContain("fixture stderr");
});
