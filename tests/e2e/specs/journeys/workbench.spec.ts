import { expect, type Page } from "@playwright/test";
import { test } from "../../fixtures/local-runs";
import { mockPersonalBoard } from "../../fixtures/workbench";

function quickAdd(page: Page, laneName: string) {
  const lane = page.getByRole("region", { name: laneName, exact: true });
  return {
    lane,
    add: lane.getByRole("button", { name: `Add task to ${laneName}`, exact: true }),
    input: lane.getByRole("textbox", { name: "Task title", exact: true }),
  };
}

test("workbench tasks persist, move between lanes and delete only after confirmation", async ({
  page,
  localWeb,
}) => {
  const { state } = await mockPersonalBoard(page);
  await page.goto(localWeb.origin);
  await expect(page.getByRole("button", { name: "Account menu" })).toBeVisible();
  await page.getByRole("link", { name: "Open workbench" }).click();
  const nav = page.getByRole("navigation", { name: "Workspace", exact: true });
  await expect(nav.getByRole("link", { name: "Workbench", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await dialog.getByLabel("Title").fill("Review the new route");
  await dialog.getByLabel("Notes").fill("Verify on mobile");
  await dialog.getByRole("button", { name: "Create task" }).click();
  const card = page.getByRole("button", { name: /Review the new route/ });
  await expect(
    page
      .getByRole("region", { name: "To do", exact: true })
      .getByRole("button", { name: /Review the new route/ }),
  ).toBeVisible();
  await card.click();
  await dialog.getByLabel("Status").selectOption("active");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("region", { name: "Board summary" })).toContainText("Current focus");
  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "In progress", exact: true })
      .getByRole("button", { name: /Review the new route/ }),
  ).toBeVisible();
  await card.click();
  await dialog.getByLabel("Status").selectOption("done");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("value", "1");
  await card.click();
  await dialog.getByRole("button", { name: "Delete task" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(card).toBeVisible();
  await card.click();
  await dialog.getByRole("button", { name: "Delete task" }).click();
  await dialog.getByRole("button", { name: "Confirm delete" }).click();
  await expect(card).toHaveCount(0);
  expect(state.board).toEqual({ revision: 5, tasks: [] });
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(nav).toBeVisible();
  const more = nav.getByRole("button", { name: "More destinations" });
  await more.click();
  await expect(page.getByRole("menuitem", { name: "Workspace guide" })).toBeVisible();
  await more.press("Escape");
  await expect(more).toBeFocused();
});

for (const laneName of ["In progress", "Done"]) {
  test(`quick add creates tasks in ${laneName} on Enter and discards drafts on Escape`, async ({
    page,
    localWeb,
  }) => {
    const { state } = await mockPersonalBoard(page);
    await page.goto(`${localWeb.origin}/workbench`);
    const { lane, add, input } = quickAdd(page, laneName);
    const title = "Review the release checklist";
    const discarded = "Discard this draft";

    await add.click();
    await expect(input).toBeVisible();
    await expect(
      lane.getByRole("button", { name: `Cancel adding task to ${laneName}` }),
    ).toBeVisible();
    await expect(input).toHaveJSProperty("tagName", "INPUT");
    await expect(page.getByRole("dialog")).toBeHidden();
    await input.fill(discarded);
    await input.press("Escape");
    await expect(add).toBeFocused();
    await expect(input).toBeHidden();
    await expect(page.getByRole("button", { name: discarded, exact: true })).toHaveCount(0);
    expect(state.board).toEqual({ revision: 1, tasks: [] });

    await add.click();
    await expect(input).toHaveValue("");
    await input.fill(title);
    await input.press("Enter");
    await expect(input).toBeHidden();
    await expect(lane.getByRole("button", { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: title, exact: true })).toHaveCount(1);
    expect(state.board.revision).toBe(2);
    await page.reload();
    await expect(lane.getByRole("button", { name: title, exact: true })).toBeVisible();
  });
}

test("local check links stay private to each account and board", async ({ page, localWeb }) => {
  const task = { id: "same-id", title: "Review build", stage: "todo", note: "" };
  const run = {
    id: "e1e8e7ba-831f-46c1-a16a-1f76ab9646ea",
    kind: "check",
    status: "succeeded",
    createdAt: "2026-01-01T00:00:00Z",
    startedAt: null,
    finishedAt: "2026-01-01T00:00:01Z",
    exitCode: 0,
    error: null,
    logTruncated: false,
  };
  let account = "first";
  await page.route("**/rpc/auth/session/get", (route) => {
    const user = { id: account, name: account, email: `${account}@example.test` };
    return route.fulfill({
      json: {
        json: {
          user,
          session: { id: account },
          account: { ...user, role: "member", permissions: [], settings: { menuLabel: "name" } },
        },
      },
    });
  });
  await page.route("**/api/auth/organization/list", (route) =>
    route.fulfill({
      json: [{ id: "team", name: "Shared team" }],
    }),
  );
  await page.route("**/rpc/*/board/get", (route) =>
    route.fulfill({
      json: { json: { revision: 1, tasks: [task] } },
    }),
  );
  let history: "offline" | "empty" | "populated" = "offline";
  await page.route("**/api/local/runs", (route) =>
    history === "offline"
      ? route.fulfill({ status: 503 })
      : route.fulfill({ json: history === "empty" ? [] : [run] }),
  );
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/board/update")) writes.push(request.url());
  });
  const editor = page.getByRole("dialog");
  async function open(orgId?: string) {
    await page.goto(`${localWeb.origin}/workbench${orgId ? "?orgId=" + orgId : ""}`);
    await page.getByRole("button", { name: task.title, exact: true }).click();
    await expect(editor.getByRole("group", { name: "Local check" })).toBeVisible();
  }
  await open("team");
  await editor.getByRole("button", { name: "Link a check" }).click();
  await expect(editor.getByText("Could not load local checks.")).toBeVisible();
  const refresh = editor.getByRole("button", { name: "Refresh checks" });
  history = "empty";
  await refresh.click();
  await expect(editor.getByText("No local checks yet.")).toBeVisible();
  await expect(editor.getByRole("link", { name: /Open local runs/ })).toHaveAttribute(
    "href",
    "/runs",
  );
  history = "populated";
  await refresh.click();
  await editor.getByRole("combobox", { name: "Choose a local check" }).selectOption(run.id);
  const link = editor.getByRole("link", { name: /View result and logs/ });
  await expect(link).toBeVisible();
  await open();
  await expect(link).toHaveCount(0);
  account = "second";
  await open("team");
  await expect(link).toHaveCount(0);
  account = "first";
  await open("team");
  await expect(link).toBeVisible();
  expect(writes).toEqual([]);
});
