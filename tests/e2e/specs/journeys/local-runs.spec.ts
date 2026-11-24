import { expect, type Page } from "@playwright/test";
import { test } from "../../fixtures/local-runs";
import { mockPersonalBoard } from "../../fixtures/workbench";

// Install before navigation so the first poll and every subsequent timer use the same clock.
async function openRuns(page: Page, origin: string, selectedRunId?: string) {
  await page.clock.install({ time: "2025-01-01T00:00:00Z" });
  await page.clock.pauseAt("2025-01-01T00:01:00Z");
  const url = new URL("/runs", origin);
  if (selectedRunId) url.searchParams.set("run", selectedRunId);
  await page.goto(url.href);
}

const newerRunId = "80000000-0000-4000-8000-000000000001";
const olderRunId = "80000000-0000-4000-8000-000000000002";
const firstRunner = { "x-kipivo-runner-instance": "80000000-0000-4000-8000-000000000010" };
const secondRunner = { "x-kipivo-runner-instance": "80000000-0000-4000-8000-000000000020" };

function completedRun(id: string, createdAt: string) {
  return {
    id,
    kind: "check",
    status: "succeeded",
    createdAt,
    startedAt: createdAt,
    finishedAt: createdAt,
    exitCode: 0,
    error: null,
    logTruncated: false,
  };
}

test("a disappeared selection returns to the latest run and keeps submission available", async ({
  page,
  localWeb,
}) => {
  const newer = completedRun(newerRunId, "2025-01-01T00:00:01Z");
  const older = completedRun(olderRunId, "2025-01-01T00:00:00Z");
  let removeOlder = false;
  await page.route("**/api/local/runs", (route) =>
    route.fulfill({ json: removeOlder ? [newer] : [newer, older] }),
  );
  await page.route(`**/api/local/runs/${newer.id}`, (route) =>
    route.fulfill({ json: { ...newer, logs: "latest output" } }),
  );
  await page.route(`**/api/local/runs/${older.id}`, (route) =>
    route.fulfill(
      removeOlder
        ? { status: 404, json: { error: "not found" } }
        : { json: { ...older, logs: "older output" } },
    ),
  );
  await openRuns(page, localWeb.origin);
  const details = page.getByRole("region", { name: "Run details" });
  const olderEntry = page.getByRole("button", { name: new RegExp(older.id) });
  await expect(details.getByRole("log")).toHaveText("latest output");
  await olderEntry.click();
  await expect(details.getByRole("log")).toHaveText("older output");

  removeOlder = true;
  await page.clock.fastForward(1000);
  await expect(olderEntry).toBeHidden({ timeout: 3000 });
  await expect(details.getByRole("log")).toHaveText("latest output");
  await expect(
    page.getByText("Showing the latest available run instead.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Run checks" })).toBeEnabled();
});

test("polling and revisiting finished runs do not reload their logs", async ({
  page,
  localWeb,
}) => {
  const run = completedRun(newerRunId, "2025-01-01T00:00:01Z");
  const earlier = completedRun(olderRunId, "2025-01-01T00:00:00Z");
  let history = [run];
  let detailRequests = 0;
  await page.route("**/api/local/runs", (route) =>
    route.fulfill({ headers: firstRunner, json: history }),
  );
  await page.route(`**/api/local/runs/${run.id}`, (route) => {
    detailRequests++;
    return route.fulfill({ headers: firstRunner, json: { ...run, logs: "finished output" } });
  });
  await page.route(`**/api/local/runs/${earlier.id}`, (route) =>
    route.fulfill({ headers: firstRunner, json: { ...earlier, logs: "earlier finished output" } }),
  );
  await openRuns(page, localWeb.origin);
  await expect(page.getByRole("log")).toHaveText("finished output");
  const earlierButton = page.getByRole("button", { name: new RegExp(earlier.id) });
  await expect(earlierButton).toBeHidden();
  history = [run, earlier];
  await page.clock.fastForward(1000);
  await expect(earlierButton).toBeVisible();
  expect(detailRequests).toBe(1);
  await earlierButton.click();
  await expect(page.getByRole("log")).toHaveText("earlier finished output");
  await page.getByRole("button", { name: new RegExp(run.id) }).click();
  await expect(page.getByRole("log")).toHaveText("finished output");
  expect(detailRequests).toBe(1);
});

test("a deep-linked run stays readable outside history and is cleared when the runner changes", async ({
  page,
  localWeb,
}) => {
  const latest = completedRun(newerRunId, "2025-01-01T00:00:01Z");
  const linked = completedRun(olderRunId, "2025-01-01T00:00:00Z");
  const replacement = completedRun("80000000-0000-4000-8000-000000000003", "2025-01-01T00:00:02Z");
  let instance = firstRunner;
  let latestOnly = false;
  let newest = latest;
  let linkedRequests = 0;
  await page.route("**/api/local/runs", (route) =>
    route.fulfill({ headers: instance, json: latestOnly ? [newest] : [newest, linked] }),
  );
  await page.route(`**/api/local/runs/${linked.id}`, (route) => {
    linkedRequests++;
    return route.fulfill(
      instance === secondRunner && latestOnly
        ? { status: 404, headers: instance, json: { error: "not found" } }
        : { headers: instance, json: { ...linked, logs: "linked run output" } },
    );
  });
  await page.route(`**/api/local/runs/${latest.id}`, (route) =>
    route.fulfill({ headers: instance, json: { ...latest, logs: "output from second runner" } }),
  );
  await page.route(`**/api/local/runs/${replacement.id}`, (route) =>
    route.fulfill({
      headers: instance,
      json: { ...replacement, logs: "new output after fallback" },
    }),
  );
  await openRuns(page, localWeb.origin, linked.id);
  const log = page.getByRole("log");
  await expect(log).toHaveText("linked run output");

  latestOnly = true;
  await page.clock.fastForward(1000);
  await expect.poll(() => linkedRequests).toBe(2);
  await expect(page.getByRole("button", { name: new RegExp(linked.id) })).toBeHidden();
  await expect(log).toHaveText("linked run output");

  instance = secondRunner;
  await page.clock.fastForward(1000);
  await expect(log).toHaveText("output from second runner");
  await expect(
    page.getByText("Showing the latest available run instead.", { exact: false }),
  ).toBeVisible();
  await expect(page).toHaveURL((url) => url.searchParams.get("run") === linked.id);

  newest = replacement;
  await page.clock.fastForward(1000);
  await expect(log).toHaveText("new output after fallback");
  expect(linkedRequests).toBe(3);

  latestOnly = false;
  await page.clock.fastForward(1000);
  await expect(log).toHaveText("linked run output");
  expect(linkedRequests).toBe(4);
  await expect(
    page.getByText("The requested run could not be found.", { exact: false }),
  ).toBeHidden();
});

test("a detail reply from a replaced runner is discarded before reconnecting", async ({
  page,
  localWeb,
}) => {
  const run = completedRun(newerRunId, "2025-01-01T00:00:01Z");
  let listInstance = firstRunner;
  let sendReplacement!: () => void;
  const waitForReplacement = new Promise<void>((resolve) => {
    sendReplacement = resolve;
  });
  await page.route("**/api/local/runs", (route) =>
    route.fulfill({ headers: listInstance, json: [run] }),
  );
  await page.route(`**/api/local/runs/${run.id}`, async (route) => {
    await waitForReplacement;
    await route.fulfill({ headers: secondRunner, json: { ...run, logs: "replacement output" } });
  });
  await openRuns(page, localWeb.origin);
  const history = page.getByRole("region", { name: "Run history" });
  await expect(history).toBeVisible();
  sendReplacement();
  await expect(history).toBeHidden();
  await expect(page.getByText("Connecting to the local runner…")).toBeVisible();
  await expect(page.getByRole("log")).toBeHidden();

  listInstance = secondRunner;
  await page.clock.fastForward(1000);
  await expect(page.getByRole("log")).toHaveText("replacement output");
});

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
  await expect(page.getByRole("link", { name: "Setup instructions" })).toHaveAttribute(
    "href",
    "/docs/quickstart",
  );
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
  expect(response.headers()["x-kipivo-runner-instance"]).toBeUndefined();

  const id = (await runs.cli("run", "check")).trim();
  await expect.poll(() => runs.cli("logs", id)).toContain("fixture check started");
  const runnerHeaders = async (path = "") => {
    const response = await page.request.get(`${localWeb.origin}/api/local/runs${path}`);
    expect(response.ok()).toBe(true);
    return response.headers()["x-kipivo-runner-instance"];
  };
  const instance = await runnerHeaders();
  expect(instance).toMatch(/^[\da-f-]{36}$/);
  expect(await runnerHeaders(`/${id}`)).toBe(instance);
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
  expect(await runnerHeaders()).not.toBe(instance);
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

test("a task reopens its linked local check with the original exit code and logs", async ({
  page,
  localWeb,
  runs,
}) => {
  const { state } = await mockPersonalBoard(page);
  const id = (await runs.cli("run", "check")).trim();
  await runs.finish(7);
  await expect.poll(async () => JSON.parse(await runs.cli("status", id)).exitCode).toBe(7);
  // The link must select the saved run, even after a newer check appears.
  await runs.cli("run", "check");
  await page.goto(`${localWeb.origin}/workbench`);
  await page.getByRole("button", { name: "Add task to To do" }).click();
  const title = page.getByRole("textbox", { name: "Task title", exact: true });
  await title.fill("Check the release");
  await title.press("Enter");
  const task = page.getByRole("button", { name: "Check the release", exact: true });
  await task.click();
  const editor = page.getByRole("dialog");
  await editor.getByRole("button", { name: "Link a check" }).click();
  await editor.getByRole("combobox", { name: "Choose a local check" }).selectOption(id);
  const result = editor.getByRole("link", { name: /View result and logs/ });
  await expect(result).toHaveAttribute("href", `/runs?run=${id}`);
  expect(state.board).toEqual({
    revision: 2,
    tasks: [{ id: expect.any(String), title: "Check the release", note: "", stage: "todo" }],
  });
  await page.reload();
  await task.click();
  const [output] = await Promise.all([page.waitForEvent("popup"), result.click()]);
  try {
    const details = output.getByRole("region", { name: "Run details" });
    await expect(details).toContainText(id);
    await expect(details.getByRole("status")).toHaveText("Failed");
    await expect(details.getByText("Exit code", { exact: true }).locator("+ dd")).toHaveText("7");
    await expect(details.getByRole("log")).toContainText("fixture stderr");
  } finally {
    await output.close();
  }
  await editor.getByRole("button", { name: "Unlink check" }).click();
  await page.reload();
  await task.click();
  await expect(editor.getByRole("button", { name: "Link a check" })).toBeVisible();
  await expect(result).toHaveCount(0);
});
