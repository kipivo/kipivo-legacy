import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { test } from "../fixtures/local-runs";

function quickAdd(page: Page, laneName: string) {
  const lane = page.getByRole("region", { name: laneName, exact: true });
  return {
    lane,
    add: lane.getByRole("button", { name: `Add task to ${laneName}`, exact: true }),
    input: lane.getByRole("textbox", { name: "Task title", exact: true }),
  };
}

for (const failure of ["503", "network"] as const) {
  test(`workbench session failures (${failure}) preserve account and guest boards`, async ({
    page,
    localWeb,
  }) => {
    const user = { id: "board-account", name: "Board Member", email: "board@example.test" };
    const accountKey = `kipivo.workbench.v1:account:${user.id}`;
    const guestKey = "kipivo.workbench.v1:guest";
    const saved = (title: string) =>
      JSON.stringify([{ id: title, title, note: "", stage: "todo" }]);
    const accountData = saved("Account task");
    const guestData = saved("Guest task");
    let state: "signed-in" | "unavailable" | "signed-out" = "signed-in";
    await page.route("**/rpc/auth/session/get", (route) => {
      if (state === "unavailable")
        return failure === "503" ? route.fulfill({ status: 503 }) : route.abort();
      if (state === "signed-out") return route.fulfill({ status: 401 });
      return route.fulfill({
        json: {
          json: {
            user,
            session: { id: "board-session", expiresAt: "2099-01-01T00:00:00.000Z" },
            account: { ...user, role: "member", permissions: [], settings: { menuLabel: "name" } },
          },
        },
      });
    });
    await page.addInitScript(
      ({ accountKey, accountData, guestKey, guestData }) => {
        localStorage.setItem(accountKey, accountData);
        localStorage.setItem(guestKey, guestData);
      },
      { accountKey, accountData, guestKey, guestData },
    );
    await page.goto(`${localWeb.origin}/workbench`);
    await expect(page.getByRole("button", { name: "Account task", exact: true })).toBeVisible();
    state = "unavailable";
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("alert")).toHaveText("Unable to load your account.");
    await expect(page.getByText("Guest board", { exact: false })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), guestKey)).toBe(guestData);
    state = "signed-in";
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(page.getByRole("button", { name: "Account task", exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), accountKey)).toBe(accountData);
    state = "signed-out";
    await page.getByRole("button", { name: "Account menu" }).click();
    await expect(page.getByRole("button", { name: "Guest task", exact: true })).toBeVisible();
  });
}

for (const invalid of ["{invalid", '[{"id":"task","title":"Task","note":"","stage":"unknown"}]']) {
  test(`damaged board data (${invalid.slice(0, 8)}) can be downloaded and safely reset`, async ({
    page,
    localWeb,
  }) => {
    const key = "kipivo.workbench.v1:guest";
    await page.goto(`${localWeb.origin}/workbench`);
    await page.evaluate(({ key, invalid }) => localStorage.setItem(key, invalid), { key, invalid });
    await page.reload();
    await expect(page.getByRole("alert")).toContainText("Saved board data is invalid.");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download saved data" }).click();
    const path = await (await download).path();
    expect(path).not.toBeNull();
    expect(await readFile(path!, "utf8")).toBe(invalid);
    await page.getByRole("button", { name: "Start a new board", exact: true }).click();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(invalid);
    await page.getByRole("button", { name: "Start a new board", exact: true }).click();
    await page.getByRole("button", { name: "Back up and start new board" }).click();
    await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe("[]");
    expect(
      await page.evaluate(
        (key) =>
          Object.entries(localStorage)
            .filter(([name]) => name.startsWith(`${key}:backup:`))
            .map(([, value]) => value),
        key,
      ),
    ).toEqual([invalid]);
    const { add, input } = quickAdd(page, "To do");
    await add.click();
    await input.fill("Recovered board task");
    await input.press("Enter");
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Recovered board task", exact: true }),
    ).toBeVisible();
  });
}

test("board recovery keeps the original data if its backup cannot be saved", async ({
  page,
  localWeb,
}) => {
  const key = "kipivo.workbench.v1:guest";
  await page.goto(`${localWeb.origin}/workbench`);
  await page.evaluate((key) => {
    localStorage.setItem(key, "{invalid");
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.includes(":backup:")) throw new DOMException("Full", "QuotaExceededError");
      original.call(this, key, value);
    };
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }, key);
  await page.getByRole("button", { name: "Start a new board", exact: true }).click();
  await page.getByRole("button", { name: "Back up and start new board" }).click();
  await expect(page.getByRole("alert")).toContainText("Could not start a new board.");
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe("{invalid");
});

test("board storage access failures can be retried without offering a reset", async ({
  page,
  localWeb,
}) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key.startsWith("kipivo.workbench.v1:") && !sessionStorage.getItem("allow-board-storage"))
        throw new DOMException("Blocked", "SecurityError");
      return original.call(this, key);
    };
  });
  await page.goto(`${localWeb.origin}/workbench`);
  await expect(page.getByRole("alert")).toContainText("Cannot access browser storage.");
  await expect(page.getByRole("button", { name: "Start a new board", exact: true })).toHaveCount(0);
  await page.evaluate(() => sessionStorage.setItem("allow-board-storage", "1"));
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("button", { name: "New task", exact: true })).toBeEnabled();
});

test("English-only screens declare their language while preserving the Chinese preference", async ({
  page,
  localWeb,
}) => {
  await page.context().addCookies([{ name: "locale", value: "zh-CN", url: localWeb.origin }]);
  for (const path of ["/workbench", "/magic-link", "/email-code", "/authorize"]) {
    const response = await page.goto(`${localWeb.origin}${path}`);
    expect(await response!.text()).toMatch(/<html\b[^>]*lang="en"/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    if (path !== "/workbench")
      await expect(page.locator('[data-slot="theme-selector"]')).toHaveAttribute("lang", "zh-CN");
  }
  await page.goto(`${localWeb.origin}/workbench`);
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.getByRole("heading", { name: "登录 Kipivo", exact: true })).toBeVisible();
  expect((await page.context().cookies()).find((cookie) => cookie.name === "locale")?.value).toBe(
    "zh-CN",
  );
});

for (const laneName of ["In progress", "Done"]) {
  test(`quick add creates tasks in ${laneName} on Enter and discards drafts on Escape`, async ({
    page,
    localWeb,
  }) => {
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

    await add.click();
    await expect(input).toHaveValue("");
    await input.fill(title);
    await input.press("Enter");
    await expect(input).toBeHidden();
    await expect(lane.getByRole("button", { name: title, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: title, exact: true })).toHaveCount(1);
  });
}

for (const { device, viewport, placement } of [
  { device: "desktop", viewport: { width: 1440, height: 900 }, placement: "right" },
  { device: "mobile", viewport: { width: 390, height: 844 }, placement: "center" },
]) {
  test(`${device} task dialog opens at the ${placement} and returns focus on dismissal`, async ({
    page,
    localWeb,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto(`${localWeb.origin}/workbench`);
    const { lane, add, input } = quickAdd(page, "In progress");
    const title = "Review the release checklist";
    await add.click();
    await input.fill(title);
    await input.press("Enter");

    const task = lane.getByRole("button", { name: title, exact: true });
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
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("kipivo.workbench.v1:"))
        throw new DOMException("Full", "QuotaExceededError");
      original.call(this, key, value);
    };
  });
  await dialog.getByRole("button", { name: "Delete task" }).press("Enter");
  await dialog.getByRole("button", { name: "Confirm delete" }).press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("Could not delete");
  await page.keyboard.press("Escape");
  await expect(task).toBeFocused();
});
