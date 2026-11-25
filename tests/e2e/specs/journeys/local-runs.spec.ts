import { expect, type Page } from "@playwright/test";
import { test } from "../../fixtures/local-runs";
import { mockPersonalBoard } from "../../fixtures/workbench";

async function openRuns(page: Page, origin: string, selectedRunId?: string) {
  const url = new URL("/runs", origin);
  if (selectedRunId) url.searchParams.set("run", selectedRunId);
  await page.goto(url.href);
}

function gate() {
  let open!: () => void;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

test("logs arriving during the detail request are merged without polling or duplicates", async ({
  page,
  localWeb,
  runs,
}) => {
  const id = (await runs.cli("run", "check")).trim();
  await expect.poll(() => runs.cli("logs", id)).toContain("fixture check started");
  const captured = gate();
  const release = gate();
  let detailRequests = 0;
  let streamRequests = 0;
  let listRequests = 0;
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/local/runs/events") streamRequests++;
    if (path === "/api/local/runs" && request.method() === "GET") listRequests++;
  });
  await page.route(`**/api/local/runs/${id}`, async (route) => {
    detailRequests++;
    const response = await route.fetch();
    captured.open();
    await release.wait;
    await route.fulfill({ response });
  });
  try {
    await openRuns(page, localWeb.origin, id);
    await captured.wait;
    await runs.finish(0);
    await expect
      .poll(async () => JSON.parse(await runs.cli("status", id)).status)
      .toBe("succeeded");
    release.open();
    const log = page.getByRole("log");
    await expect(log).toContainText("fixture check finished");
    expect(await log.textContent()).toBe(await runs.cli("logs", id));
    expect(detailRequests).toBe(1);
    expect(streamRequests).toBe(1);
    expect(listRequests).toBe(0);
  } finally {
    release.open();
  }
});

for (const retry of ["reselecting the run", "a runner update"] as const) {
  test(`details recover after a temporary failure by ${retry} on the same stream`, async ({
    page,
    localWeb,
    runs,
  }) => {
    const id = (await runs.cli("run", "check")).trim();
    await expect.poll(() => runs.cli("logs", id)).toContain("fixture check started");
    let streamRequests = 0;
    let detailRequests = 0;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/local/runs/events") streamRequests++;
    });
    await page.route(`**/api/local/runs/${id}`, (route) => {
      if (++detailRequests === 1) {
        return route.fulfill({
          status: 503,
          json: { error: "Test detail temporarily unavailable." },
        });
      }
      return route.continue();
    });

    await openRuns(page, localWeb.origin, id);
    const error = page.getByText("Could not load the run output. Select the run again to retry.");
    await expect(error).toBeVisible();
    if (retry === "reselecting the run") {
      await page.getByRole("region", { name: "Run history" }).getByRole("button").click();
    } else {
      await runs.finish(0);
    }
    await expect(page.getByRole("log")).toContainText("fixture check started");
    await expect(error).toHaveCount(0);
    expect(detailRequests).toBe(2);
    expect(streamRequests).toBe(1);
  });
}

test("reconnecting to the same runner recovers logs written while disconnected", async ({
  page,
  localWeb,
  runs,
}) => {
  await page.addInitScript(() => {
    const fetchStream = window.fetch;
    window.fetch = (input, init) => {
      if (input !== "/api/local/runs/events") return fetchStream(input, init);
      const drop = new AbortController();
      window.addEventListener("drop-test-stream", () => drop.abort(), {
        once: true,
        signal: init?.signal ?? undefined,
      });
      return fetchStream(input, {
        ...init,
        signal: AbortSignal.any([drop.signal, ...(init?.signal ? [init.signal] : [])]),
      });
    };
  });
  const id = (await runs.cli("run", "check")).trim();
  await openRuns(page, localWeb.origin, id);
  const log = page.getByRole("log");
  await expect(log).toContainText("fixture check started");
  await page.route("**/api/local/runs/events", (route) =>
    route.fulfill({ status: 503, json: { error: "Test stream temporarily unavailable." } }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("drop-test-stream")));
  await expect(page.getByText("Connection interrupted.", { exact: false })).toBeVisible();
  await runs.finish(0);
  await expect.poll(async () => JSON.parse(await runs.cli("status", id)).status).toBe("succeeded");
  await page.unroute("**/api/local/runs/events");
  await expect(log).toContainText("fixture check finished");
  expect(await log.textContent()).toBe(await runs.cli("logs", id));
});

test("a replaced runner invalidates an in-flight detail and reloads on the new stream", async ({
  page,
  localWeb,
  runs,
}) => {
  const id = (await runs.cli("run", "check")).trim();
  await expect.poll(() => runs.cli("logs", id)).toContain("fixture check started");
  const captured = gate();
  const release = gate();
  let detailRequests = 0;
  await page.route(`**/api/local/runs/${id}`, async (route) => {
    if (++detailRequests > 1) return route.continue();
    const response = await route.fetch();
    captured.open();
    await release.wait;
    await route.fulfill({ response }).catch(() => {});
  });
  try {
    await openRuns(page, localWeb.origin, id);
    await captured.wait;
    await runs.restart();
    await expect(page.getByRole("region", { name: "Run details" }).getByRole("status")).toHaveText(
      "Failed",
    );
    release.open();
    await expect(page.getByRole("log")).toContainText("fixture check started");
    expect(detailRequests).toBeGreaterThanOrEqual(2);
  } finally {
    release.open();
  }
});

test("run history offers the next action as a runner goes from offline to connected", async ({
  page,
  localWeb,
  runs,
}) => {
  await page.route("**/api/local/runs/events", (route) =>
    route.fulfill({ status: 503, json: { error: "Local runner unavailable." } }),
  );
  await openRuns(page, localWeb.origin);
  await expect(page.getByRole("heading", { name: "Connect your local runner" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Setup instructions" })).toHaveAttribute(
    "href",
    "/docs/quickstart",
  );
  await expect(page.getByText("bun run kpdev runner serve", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Run details" })).toBeHidden();
  expect(runs.runnerOrigin()).toBeTruthy();
  await page.unroute("**/api/local/runs/events");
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

  await expect(details.getByRole("status")).toHaveText("Passed");
  await expect(details.getByRole("log")).toContainText("fixture check finished");
  await runs.restart();
  expect(await runnerHeaders()).not.toBe(instance);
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
