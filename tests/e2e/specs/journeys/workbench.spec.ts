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
  await expect(page.getByRole("heading", { name: "Add your first task" })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search tasks" })).toBeHidden();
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
  await expect(page.getByRole("menuitem", { name: "Docs", exact: true })).toHaveAttribute(
    "href",
    "/docs",
  );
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

test("custom task shortcuts replace native input bindings and keep submit buttons usable", async ({
  page,
  localWeb,
}) => {
  const { accountId, state } = await mockPersonalBoard(page);
  await page.addInitScript((id) => {
    localStorage.setItem(
      `kipivo-shortcuts:${id}`,
      JSON.stringify({
        createTask: ["Shift+Enter"],
        discardDraft: ["Shift+Escape"],
        clearTaskSearch: ["Shift+Escape"],
      }),
    );
  }, accountId);
  await page.goto(`${localWeb.origin}/workbench`);
  const { lane, add, input } = quickAdd(page, "To do");
  await add.click();
  await input.fill("First draft");
  await input.dispatchEvent("keydown", {
    key: "Enter",
    code: "Enter",
    shiftKey: true,
    isComposing: true,
  });
  await input.press("Enter");
  await input.press("Escape");
  await expect(input).toHaveValue("First draft");
  await input.press("Shift+Escape");
  await expect(add).toBeFocused();
  expect(state.board.tasks).toHaveLength(0);

  await add.click();
  await input.press("Shift+Enter");
  await expect(input).toBeFocused();
  await input.fill("Custom submit");
  await input.press("Shift+Enter");
  await expect(lane.getByRole("button", { name: "Custom submit" })).toBeVisible();
  await add.click();
  await input.fill("Button submit");
  await lane.getByRole("button", { name: "Add task", exact: true }).press("Enter");
  await expect(lane.getByRole("button", { name: "Button submit" })).toBeVisible();
  expect(state.board.tasks).toHaveLength(2);

  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.fill("Custom");
  await search.press("Escape");
  await expect(search).toHaveValue("Custom");
  await search.press("Shift+Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
});

test("editing and adding tasks keeps filtered results and keyboard focus usable", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page, [{ id: "check", title: "Check output", note: "", stage: "todo" }]);
  await page.goto(`${localWeb.origin}/workbench`);
  const board = page.getByRole("region", { name: "Task board" });
  const search = board.getByRole("searchbox", { name: "Search tasks" });
  await search.fill("check");
  await board.getByRole("button", { name: "Check output", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Document output");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("button", { name: "New task", exact: true })).toBeFocused();
  await expect(search).toHaveValue("check");
  await expect(board.getByRole("status")).toHaveText("No matching tasks");

  const { lane, add, input } = quickAdd(page, "To do");
  await add.click();
  await input.fill("Review output");
  await input.press("Enter");
  await expect(search).toHaveValue("");
  await expect(lane.getByRole("button", { name: "Review output", exact: true })).toBeVisible();
  await expect(lane.getByRole("button", { name: "Document output", exact: true })).toBeVisible();
});

test.describe("task search on touch screens", () => {
  test.use({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true });

  test("filters titles and notes without changing the saved board", async ({ page, localWeb }) => {
    const tasks = [
      {
        id: "title-match",
        title: "Prepare release checklist",
        note: "Verify output",
        stage: "todo" as const,
      },
      {
        id: "note-match",
        title: "Audit build",
        note: "Summarize the release",
        stage: "active" as const,
      },
      { id: "unmatched", title: "Archive reports", note: "Clean up", stage: "done" as const },
    ];
    const { state } = await mockPersonalBoard(page, tasks);
    const writes: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/board/update")) writes.push(request.url());
    });

    await page.goto(`${localWeb.origin}/workbench`);
    const board = page.getByRole("region", { name: "Task board" });
    const search = board.getByRole("searchbox", { name: "Search tasks" });
    const clear = board.getByRole("button", { name: "Clear search" });
    const titleMatch = board.getByRole("button", { name: /^Prepare release checklist/ });
    const noteMatch = board.getByRole("button", { name: /^Audit build/ });
    const unmatched = board.getByRole("button", { name: /^Archive reports/ });
    const noResults = board.getByText("No matching tasks", { exact: true });
    await expect(search).toHaveAttribute("type", "search");
    await expect(unmatched).toBeVisible();

    await search.fill("  ReLeAsE  ");
    await expect(titleMatch).toBeVisible();
    await expect(noteMatch).toBeVisible();
    await expect(unmatched).toBeHidden();
    await noteMatch.click();
    const editor = page.getByRole("dialog", { name: "Edit task" });
    await expect(editor.getByLabel("Title")).toHaveValue("Audit build");
    await expect(editor.getByLabel("Notes")).toHaveValue("Summarize the release");
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();

    await search.fill("unrelated term");
    await expect(noResults).toBeVisible();
    await expect(titleMatch).toBeHidden();
    await expect(noteMatch).toBeHidden();
    const progress = page.getByRole("progressbar", { name: "Task completion" });
    await expect(progress).toHaveAttribute("max", "3");
    await expect(progress).toHaveAttribute("value", "1");

    await clear.tap();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(unmatched).toBeVisible();
    await search.fill("audit");
    await expect(unmatched).toBeHidden();
    await search.press("Escape");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(unmatched).toBeVisible();
    expect(state.board).toEqual({ revision: 1, tasks });

    expect(writes).toEqual([]);
  });
});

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
