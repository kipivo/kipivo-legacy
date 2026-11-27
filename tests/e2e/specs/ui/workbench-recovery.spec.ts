import { expect, type Page, type Route } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { test } from "../../fixtures/local-runs";
import { mockPersonalBoard } from "../../fixtures/workbench";

const guestKey = "kipivo.workbench.v1:guest";
const guestTitle = "Unrelated legacy guest task";
const guestData = JSON.stringify([{ id: "old-guest", title: guestTitle, note: "", stage: "todo" }]);
const guestEventsKey = "workbench-test-guest-events";

async function watchLegacyGuestBoard(page: Page) {
  await page.addInitScript(
    ({ guestKey, guestData, guestTitle, guestEventsKey }) => {
      const { getItem, setItem, removeItem, clear } = Storage.prototype;
      if (getItem.call(localStorage, guestKey) === null)
        setItem.call(localStorage, guestKey, guestData);
      const matchesGuest = (key: string) => key === guestKey || key.startsWith(`${guestKey}:`);
      function record(event: string) {
        const history = getItem.call(sessionStorage, guestEventsKey) ?? "";
        setItem.call(sessionStorage, guestEventsKey, `${history}${event}\n`);
      }
      Storage.prototype.getItem = function (key) {
        if (this === localStorage && matchesGuest(key)) record("read");
        return getItem.call(this, key);
      };
      Storage.prototype.setItem = function (key, value) {
        if (this === localStorage && matchesGuest(key)) record("write");
        setItem.call(this, key, value);
      };
      Storage.prototype.removeItem = function (key) {
        if (this === localStorage && matchesGuest(key)) record("remove");
        removeItem.call(this, key);
      };
      Storage.prototype.clear = function () {
        if (this === localStorage) record("clear");
        clear.call(this);
      };
      new MutationObserver((mutations) => {
        if (
          mutations.some(({ type, target, addedNodes }) => {
            const nodes = type === "characterData" ? [target] : Array.from(addedNodes);
            return nodes.some((node) => node.textContent?.includes(guestTitle));
          })
        )
          record("render");
      }).observe(document, { childList: true, characterData: true, subtree: true });
    },
    { guestKey, guestData, guestTitle, guestEventsKey },
  );
}

async function expectLegacyGuestBoardUntouched(page: Page) {
  await expect(page.getByText(guestTitle, { exact: true })).toHaveCount(0);
  const state = await page.evaluate(
    ({ guestKey, guestEventsKey }) => ({
      events: sessionStorage.getItem(guestEventsKey),
      data: Object.entries(localStorage).find(([key]) => key === guestKey)?.[1],
    }),
    { guestKey, guestEventsKey },
  );
  expect(state).toEqual({ events: null, data: guestData });
}

async function restoreBoard(page: Page, value: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore board from backup" }).click();
  await (
    await chooser
  ).setFiles({
    name: "kipivo-board-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(value),
  });
}

test("a signed-out workbench requests sign-in without opening a legacy guest board", async ({
  page,
  localWeb,
}) => {
  await mockPersonalBoard(page);
  await page.route("**/rpc/auth/session/get", (route) => route.fulfill({ json: { json: null } }));
  await watchLegacyGuestBoard(page);
  await page.goto(`${localWeb.origin}/workbench`);
  await expect(page).toHaveURL(
    (url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/workbench",
  );
  await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCount(0);
  await expectLegacyGuestBoardUntouched(page);
});

test("workbench waits for the selected board while teams load independently", async ({
  page,
  localWeb,
}) => {
  function holdResponse() {
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    return { pending, release };
  }

  const session = holdResponse();
  const personal = holdResponse();
  const teams = holdResponse();
  const team = holdResponse();
  const teamName = "Operations and Enterprise Customer Support Response Team";
  let failTeamLoad = true;
  await mockPersonalBoard(page, [
    { id: "private", title: "Personal checklist", note: "", stage: "todo" },
  ]);
  await page.route("**/rpc/auth/session/get", async (route) => {
    await session.pending;
    await route.fallback();
  });
  await page.route("**/rpc/accounts/board/get", async (route) => {
    await personal.pending;
    await route.fallback();
  });
  await page.route("**/api/auth/organization/list", async (route) => {
    await teams.pending;
    await route.fulfill({ json: [{ id: "ops", name: teamName }] });
  });
  await page.route("**/rpc/orgs/board/get", async (route) => {
    await team.pending;
    if (failTeamLoad) {
      await route.fulfill({ status: 503 });
      return;
    }
    await route.fulfill({
      json: {
        json: {
          revision: 1,
          tasks: [{ id: "shared", title: "Team checklist", note: "", stage: "todo" }],
        },
      },
    });
  });

  const chooser = page
    .getByRole("main")
    .locator("header")
    .getByRole("combobox", { name: "Choose board" });
  const personalTask = page.getByRole("button", { name: "Personal checklist", exact: true });
  const teamTask = page.getByRole("button", { name: "Team checklist", exact: true });
  const newTask = page.getByRole("button", { name: "New task", exact: true });
  const loading = page.getByRole("status").filter({ hasText: "Opening your board…" });
  const heading = page.getByRole("heading", { name: "Workbench" });

  try {
    await page.goto(`${localWeb.origin}/workbench`);
    await expect(loading).toBeVisible();
    const initialHeading = await heading.boundingBox();
    expect(initialHeading).not.toBeNull();
    session.release();
    await expect(page.getByText("Personal board", { exact: true })).toBeVisible();
    expect((await heading.boundingBox())?.y).toBe(initialHeading?.y);
    await expect(loading).toBeVisible();
    await expect(newTask).toHaveCount(0);

    personal.release();
    await expect(personalTask).toBeVisible();
    expect((await heading.boundingBox())?.y).toBe(initialHeading?.y);
    await expect(loading).toHaveCount(0);
    await expect(chooser).toHaveCount(0);

    teams.release();
    await chooser.click();
    await page.getByRole("option", { name: teamName }).click();
    await expect(page).toHaveURL(/orgId=ops/);
    await expect(heading).toBeVisible();
    await expect(loading).toBeVisible();
    await expect(personalTask).toHaveCount(0);
    await expect(newTask).toHaveCount(0);
    await expect(chooser).toBeEnabled();

    team.release();
    await expect(page.getByRole("alert")).toHaveText("Unable to load this team board.");
    await chooser.click();
    await page.getByRole("option", { name: "Personal board" }).click();
    await expect(personalTask).toBeVisible();

    failTeamLoad = false;
    await chooser.click();
    await page.getByRole("option", { name: teamName }).click();
    await expect(teamTask).toBeVisible();
    expect((await heading.boundingBox())?.y).toBe(initialHeading?.y);

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(newTask).toBeVisible();
    const teamLabel = chooser.locator("[data-slot=select-value]");
    await expect(teamLabel).toHaveText(teamName);
    expect(await teamLabel.evaluate((label) => label.scrollWidth > label.clientWidth)).toBe(true);

    await chooser.click();
    await page.getByRole("option", { name: "Personal board" }).click();
    await expect(personalTask).toBeVisible();
    await expect(teamTask).toHaveCount(0);
  } finally {
    session.release();
    personal.release();
    teams.release();
    team.release();
  }
});

for (const failure of ["503", "network"] as const) {
  test(`session failures (${failure}) and expiration never fall back to a guest board`, async ({
    page,
    localWeb,
  }) => {
    const { accountId } = await mockPersonalBoard(page, [
      { id: "account-task", title: "Account task", note: "", stage: "todo" },
    ]);
    const accountKey = `kipivo.workbench.v1:account:${accountId}`;
    const accountData = JSON.stringify([
      { id: "backup", title: "Local account backup", note: "", stage: "todo" },
    ]);
    await watchLegacyGuestBoard(page);
    await page.addInitScript(
      ({ accountKey, accountData }) => localStorage.setItem(accountKey, accountData),
      {
        accountKey,
        accountData,
      },
    );
    const nextUser = {
      id: "next-board-account",
      name: "Next Member",
      email: "next@example.test",
    };
    let state: "signed-in" | "unavailable" | "signed-out" | "next-account" = "signed-in";
    await page.route("**/rpc/auth/session/get", (route) => {
      if (state === "unavailable")
        return failure === "503" ? route.fulfill({ status: 503 }) : route.abort();
      if (state === "signed-out") return route.fulfill({ status: 401 });
      if (state === "next-account") {
        return route.fulfill({
          json: {
            json: {
              user: nextUser,
              session: { id: "next-board-session" },
              account: {
                ...nextUser,
                role: "member",
                permissions: [],
                settings: { menuLabel: "name" },
              },
            },
          },
        });
      }
      return route.fallback();
    });
    await page.goto(`${localWeb.origin}/workbench`);
    const accountTask = page.getByRole("button", { name: "Account task", exact: true });
    await expect(accountTask).toBeVisible();
    state = "unavailable";
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("alert")).toHaveText("Unable to load your account.");
    await expect(accountTask).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCount(0);
    await expectLegacyGuestBoardUntouched(page);
    state = "signed-in";
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(accountTask).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), accountKey)).toBe(accountData);
    // Expiration can first surface on a board write while the editor is already open.
    await accountTask.click();
    const editor = page.getByRole("dialog");
    await editor.getByRole("textbox", { name: "Title", exact: true }).fill("Private draft");
    await page.route("**/rpc/accounts/board/update", (route) => route.fulfill({ status: 401 }));
    state = "signed-out";
    await editor.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname === "/sign-in" && url.searchParams.get("next") === "/workbench",
    );
    await expect(accountTask).toHaveCount(0);
    await expect(editor).toHaveCount(0);
    await expectLegacyGuestBoardUntouched(page);

    state = "unavailable";
    await page.goto(`${localWeb.origin}/workbench`);
    await expect(page.getByRole("alert")).toHaveText("Unable to load your account.");
    await page.route("**/rpc/accounts/board/get", (route) => {
      expect(route.request().postDataJSON().json).toEqual({ id: nextUser.id });
      return route.fulfill({
        json: {
          json: {
            revision: 1,
            tasks: [{ id: "next-task", title: "Next account task", note: "", stage: "todo" }],
          },
        },
      });
    });
    state = "next-account";
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Next account task", exact: true }),
    ).toBeVisible();
    await expect(accountTask).toHaveCount(0);
    await expectLegacyGuestBoardUntouched(page);
  });
}

for (const changedTask of ["edited", "other"] as const) {
  test(`account board recovers from a conflict on the ${changedTask} task`, async ({
    page,
    localWeb,
  }) => {
    const { state } = await mockPersonalBoard(page, [
      { id: "edited", title: "Release checklist", note: "", stage: "todo" },
      { id: "other", title: "Deployment notes", note: "", stage: "todo" },
    ]);
    await page.route("**/rpc/accounts/board/watch", (route) =>
      route.fulfill({ json: { json: { changed: false, retryAfterMs: 15_000 } } }),
    );

    await page.goto(localWeb.origin);
    await page.getByRole("link", { name: "Open workbench" }).click();
    const card = page.getByRole("button", { name: /^Release checklist/ });
    await card.click();
    const editor = page.getByRole("dialog");
    const title = editor.getByRole("textbox", { name: "Title", exact: true });
    const notes = editor.getByRole("textbox", { name: /Notes/ });
    const save = editor.getByRole("button", { name: "Save changes" });
    await title.fill("Final release checklist");

    state.board = {
      revision: 2,
      tasks: state.board.tasks.map((task) =>
        task.id === changedTask ? { ...task, note: "Saved in another browser" } : task,
      ),
    };
    await save.click();
    await expect(title).toHaveValue("Final release checklist");

    if (changedTask === "edited") {
      await expect(editor.getByRole("alert")).toContainText("This task changed");
      await expect(save).toBeDisabled();
      await expect(editor.getByRole("button", { name: "Delete task" })).toHaveCount(0);
      expect(state.board.revision).toBe(2);
      await editor.getByRole("button", { name: "Cancel" }).click();
      await expect(card).toBeFocused();
      await card.click();
      await expect(notes).toHaveValue("Saved in another browser");
      await title.fill("Final release checklist");
    } else {
      await expect(editor.getByRole("alert")).toContainText(
        "Your board changed in another browser.",
      );
      await expect(save).toBeEnabled();
    }

    await save.click();
    await expect(editor).toBeHidden();
    expect(state.board.tasks).toContainEqual(
      expect.objectContaining({ id: changedTask, note: "Saved in another browser" }),
    );
    expect(state.board.tasks).toContainEqual(
      expect.objectContaining({ id: "edited", title: "Final release checklist" }),
    );
  });
}

test("board synchronization pauses when hidden or offline and rechecks on return", async ({
  page,
  localWeb,
}) => {
  const original = { id: "task", title: "Original task", note: "", stage: "todo" } as const;
  const { state } = await mockPersonalBoard(page, [original]);
  let watches = 0;
  await page.route("**/rpc/accounts/board/watch", (route) => {
    // Leave the first watch in flight so the visibility change must abort it.
    if (++watches > 1) return route.fallback();
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
  });
  await page.clock.install();
  await page.goto(`${localWeb.origin}/workbench`);
  await expect(page.getByRole("alert")).toHaveText("Unable to load your personal board.");
  await expect(page.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  expect(watches).toBe(0);
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
  });
  await expect(page.getByRole("button", { name: original.title, exact: true })).toBeVisible();
  await expect.poll(() => watches).toBe(1);

  const canceled = page.waitForEvent("requestfailed", {
    predicate: (request) => request.url().endsWith("/rpc/accounts/board/watch"),
  });
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect((await canceled).failure()?.errorText).toContain("ERR_ABORTED");
  state.board = { revision: 2, tasks: [{ ...original, title: "Updated while hidden" }] };
  await page.clock.runFor(16_000);
  expect(watches).toBe(1);

  const resumed = page.waitForResponse((response) =>
    response.url().endsWith("/rpc/accounts/board/watch"),
  );
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const changedWhileHidden = page.getByRole("button", {
    name: "Updated while hidden",
    exact: true,
  });
  await expect(changedWhileHidden).toBeVisible();
  await resumed;
  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    window.dispatchEvent(new Event("offline"));
  });
  state.board = { revision: 3, tasks: [{ ...original, title: "Updated while offline" }] };
  await page.clock.runFor(16_000);
  await expect(changedWhileHidden).toBeVisible();
  expect(watches).toBe(2);

  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    window.dispatchEvent(new Event("online"));
  });
  const latest = page.getByRole("button", { name: "Updated while offline", exact: true });
  await expect(latest).toBeVisible();
  await expect.poll(() => watches).toBe(3);

  state.board = { revision: 2, tasks: [{ ...original, title: "Out-of-order snapshot" }] };
  const stale = page.waitForResponse((response) =>
    response.url().endsWith("/rpc/accounts/board/get"),
  );
  await page.clock.runFor(15_500);
  await stale;
  await expect(latest).toBeVisible();
  await expect(page.getByText("Out-of-order snapshot", { exact: true })).toHaveCount(0);
  expect(watches).toBe(4);
});

test("older board APIs fall back to paced reads after checking access", async ({
  page,
  localWeb,
}) => {
  const original = { id: "task", title: "Original task", note: "", stage: "todo" } as const;
  const { state } = await mockPersonalBoard(page, [original]);
  let watches = 0;
  let reads = 0;
  let firstWatch: Route | undefined;
  await page.route("**/rpc/accounts/board/watch", (route) => {
    watches++;
    firstWatch = route;
  });
  await page.route("**/rpc/accounts/board/get", (route) => {
    reads++;
    return route.fallback();
  });
  await page.clock.install();
  await page.goto(`${localWeb.origin}/workbench`);
  await page.getByRole("button", { name: original.title, exact: true }).click();
  const editor = page.getByRole("dialog");
  const title = editor.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("A draft on an older service");
  await expect.poll(() => watches).toBe(1);
  await firstWatch!.fulfill({ status: 404 });
  await expect.poll(() => reads).toBe(2);
  await expect(title).toHaveValue("A draft on an older service");
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: original.title, exact: true })).toBeVisible();
  state.board = { revision: 2, tasks: [{ ...original, title: "Update from older server" }] };
  await page.clock.runFor(10_000);
  expect(reads).toBe(2);
  await page.clock.runFor(5_500);
  await expect(
    page.getByRole("button", { name: "Update from older server", exact: true }),
  ).toBeVisible();
  expect(watches).toBe(1);
});

for (const status of [403, 404]) {
  test(`team watch closes the board after access loss (${status})`, async ({ page, localWeb }) => {
    await mockPersonalBoard(page);
    const orgId = "team-access";
    const tasks = [{ id: "team-task", title: "Private team task", stage: "todo", note: "" }];
    let available = true;
    let watches = 0;
    let reads = 0;
    await page.route("**/rpc/orgs/board/get", (route) => {
      reads++;
      return available
        ? route.fulfill({ json: { json: { revision: 1, tasks } } })
        : route.fulfill({ status });
    });
    await page.route("**/rpc/orgs/board/watch", (route) => {
      watches++;
      expect(route.request().postDataJSON().json).toEqual({ orgId, revision: 1 });
      return available
        ? route.fulfill({ json: { json: { changed: false, retryAfterMs: 15_000 } } })
        : route.fulfill({ status });
    });
    await page.clock.install();
    await page.goto(`${localWeb.origin}/workbench?orgId=${orgId}`);
    const teamTask = page.getByRole("button", { name: "Private team task", exact: true });
    await teamTask.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect.poll(() => watches).toBe(1);
    available = false;
    await page.clock.runFor(15_500);
    await expect(page.getByRole("alert")).toContainText("This team board is unavailable");
    await expect(teamTask).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => reads).toBe(status === 404 ? 2 : 1);
    await page.clock.runFor(16_000);
    expect(watches).toBe(2);

    available = true;
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(teamTask).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}

test("an invalid legacy personal board can be downloaded, repaired and imported", async ({
  page,
  localWeb,
}) => {
  const { accountId, state } = await mockPersonalBoard(page);
  const key = `kipivo.workbench.v1:account:${accountId}`;
  const first = {
    id: "legacy-1",
    title: "Repaired account task",
    note: "First old note",
    stage: "done",
  };
  const second = {
    id: "legacy-2",
    title: "Other repaired task",
    note: "Second old note",
    stage: "active",
  };
  const corrected = JSON.stringify([{ ...first, legacy: "Kept in this browser" }, second]);
  const invalid = JSON.stringify([first, { ...second, id: first.id, title: " " }], null, 2);
  await page.route("**/rpc/accounts/board/update", (route) => {
    expect(route.request().postDataJSON().json).toEqual({
      id: accountId,
      revision: 1,
      tasks: [first, second],
    });
    return route.fallback();
  });
  await page.addInitScript(({ key, invalid }) => localStorage.setItem(key, invalid), {
    key,
    invalid,
  });
  await page.goto(`${localWeb.origin}/workbench`);

  const importTasks = page.getByRole("button", { name: "Import into this account" });
  await expect(importTasks).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download local backup" }).click();
  const path = await (await download).path();
  expect(path).not.toBeNull();
  expect(await readFile(path!, "utf8")).toBe(invalid);

  await restoreBoard(page, invalid);
  await expect(page.getByRole("alert")).toContainText("This backup could not be restored");
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(invalid);
  await restoreBoard(page, corrected);
  await expect(importTasks).toBeVisible();
  expect(state.board.tasks).toEqual([]);
  await importTasks.click();
  await expect(page.getByRole("button", { name: /Repaired account task/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Other repaired task/ })).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(`${key}:imported`), key)).toBe("true");
  expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), key)).toEqual(
    JSON.parse(corrected),
  );
  expect(
    await page.evaluate(
      (key) =>
        Object.entries(localStorage).find(([name]) => name.startsWith(`${key}:backup:`))?.[1],
      key,
    ),
  ).toBe(invalid);
});

test("an unreadable local backup does not block the account board", async ({ page, localWeb }) => {
  const { accountId } = await mockPersonalBoard(page, [
    { id: "cloud", title: "Cloud task", note: "", stage: "todo" },
  ]);
  await page.addInitScript((accountKey) => {
    const getItem = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key === accountKey) throw new DOMException("Blocked", "SecurityError");
      return getItem.call(this, key);
    };
  }, `kipivo.workbench.v1:account:${accountId}`);
  await page.goto(`${localWeb.origin}/workbench`);
  await expect(page.getByRole("button", { name: "Cloud task", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Import into this account" })).toHaveCount(0);
});

test("English-only screens declare their language while preserving the Chinese preference", async ({
  page,
  localWeb,
}) => {
  await page.context().addCookies([{ name: "locale", value: "zh-CN", url: localWeb.origin }]);
  await mockPersonalBoard(page);
  const boardResponse = await page.goto(`${localWeb.origin}/workbench`);
  expect(await boardResponse!.text()).toMatch(/<html\b[^>]*lang="en"/);
  await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  await page.route("**/rpc/auth/session/get", (route) => route.fulfill({ json: { json: null } }));
  for (const path of ["/authorize", "/magic-link", "/email-code"]) {
    const response = await page.goto(`${localWeb.origin}${path}`);
    expect(await response!.text()).toMatch(/<html\b[^>]*lang="en"/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator('[data-slot="theme-selector"]')).toHaveAttribute("lang", "zh-CN");
  }
  await page.getByRole("link", { name: "Back to sign in" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.getByRole("heading", { name: "登录 Kipivo", exact: true })).toBeVisible();
  await page.goBack();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect((await page.context().cookies()).find((cookie) => cookie.name === "locale")?.value).toBe(
    "zh-CN",
  );
});

for (const { device, viewport, placement } of [
  { device: "desktop", viewport: { width: 1440, height: 900 }, placement: "right" },
  { device: "mobile", viewport: { width: 390, height: 844 }, placement: "center" },
]) {
  test(`${device} task dialog opens at the ${placement} and returns focus on dismissal`, async ({
    page,
    localWeb,
  }) => {
    const title = "Review the release checklist";
    await mockPersonalBoard(page, [{ id: "task", title, note: "", stage: "active" }]);
    await page.setViewportSize(viewport);
    await page.goto(`${localWeb.origin}/workbench`);
    const task = page.getByRole("button", { name: title, exact: true });
    const dialog = page.getByRole("dialog", { name: "Edit task", exact: true });
    await task.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(title);
    await expect
      .poll(
        async () => {
          const box = await dialog.boundingBox();
          if (!box) return false;
          if (placement === "right") {
            return box.x >= viewport.width / 2 && box.x + box.width <= viewport.width + 1;
          }
          return (
            Math.abs(box.x + box.width / 2 - viewport.width / 2) <= 4 &&
            Math.abs(box.y + box.height / 2 - viewport.height / 2) <= 4
          );
        },
        { message: `The task dialog is positioned at the ${placement} of the ${device} viewport` },
      )
      .toBe(true);

    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(task).toBeFocused();

    await task.click();
    await expect
      .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(task).toBeFocused();
  });
}

test("task validation and a failed delete preserve keyboard focus", async ({ page, localWeb }) => {
  await mockPersonalBoard(page);
  await page.goto(`${localWeb.origin}/workbench`);
  const add = page.getByRole("button", { name: "New task", exact: true });
  await expect(add).toBeEnabled();
  await add.press("Enter");
  const dialog = page.getByRole("dialog");
  const title = dialog.getByLabel("Title", { exact: true });
  await title.fill("   ");
  await dialog.getByRole("button", { name: "Create task" }).press("Enter");
  await expect(title).toBeFocused();
  await expect(title).toHaveAccessibleDescription("Enter a task title.");
  await title.fill("Keep this task");
  await expect(title).not.toHaveAttribute("aria-invalid");
  await expect(dialog.getByText("Enter a task title.")).toHaveCount(0);
  await title.press("Enter");
  const task = page.getByRole("button", { name: "Keep this task", exact: true });
  await task.press("Enter");
  await page.route("**/rpc/accounts/board/update", (route) => route.fulfill({ status: 503 }));
  await dialog.getByRole("button", { name: "Delete task" }).press("Enter");
  await dialog.getByRole("button", { name: "Confirm delete" }).press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("Unable to save your board.");
  await page.keyboard.press("Escape");
  await expect(task).toBeFocused();
});
