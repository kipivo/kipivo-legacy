import { expect, type Page } from "@playwright/test";
import { test } from "../../fixtures/local-runs";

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
  await page.goto(localWeb.origin);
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
