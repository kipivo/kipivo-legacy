import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { registerAuthStack } from "../../fixtures/auth-stack";

const stack = registerAuthStack({ objectStorage: true });
const filesUrl = "/api/v1/files";
const name = "文件 (draft).bin";
const contents = Buffer.from([0, 5, 128, 255, 10]);

test("file space uploads, downloads, and deletes private files", async ({ page, playwright }) => {
  await page.goto(`${stack.origin}/files`);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Ffiles$/);
  const cookies = (await stack.firstAdmin.storageState()).cookies;
  await page.context().addCookies(cookies);
  await page.goto(`${stack.origin}/workbench`);
  await page.getByRole("link", { name: "Files", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Files", exact: true })).toBeVisible();
  await expect(page.getByText("No files yet.")).toBeVisible();

  await page.getByLabel("Choose a file").setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: contents,
  });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText("File uploaded.")).toBeVisible();

  // Reload the page to exercise PostgreSQL-backed listing and the download proxy.
  await page.reload();
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row).toContainText("5 B");
  const link = row.getByRole("link", { name: "Download" });
  const contentUrl = (await link.getAttribute("href"))!;
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toBe(name);
  expect(await readFile((await download.path())!)).toEqual(contents);

  const outside = await playwright.request.newContext({
    baseURL: stack.origin,
    extraHTTPHeaders: { Origin: stack.origin, "X-Forwarded-For": "198.51.100.105" },
  });
  try {
    expect((await outside.get(contentUrl)).status()).toBe(401);
    expect((await outside.get(filesUrl)).status()).toBe(401);
    const account = {
      name: "Another account",
      email: `files-${randomUUID()}@example.com`,
      password: randomUUID(),
    };
    expect((await outside.post("/api/auth/sign-up/email", { data: account })).status()).toBe(200);
    expect((await outside.post("/api/auth/sign-in/email", { data: account })).status()).toBe(200);
    const outsideList = await outside.get(filesUrl);
    expect(outsideList.status()).toBe(200);
    expect(await outsideList.json()).toEqual({ items: [] });
    expect((await outside.get(contentUrl)).status()).toBe(404);
    expect((await outside.delete(contentUrl.replace(/\/content$/, ""))).status()).toBe(404);
  } finally {
    await outside.dispose();
  }

  const uppercaseIdUrl = contentUrl.replace(
    /\/([0-9a-f-]+)\/content$/,
    (_, id: string) => `/${id.toUpperCase()}/content`,
  );
  const attachment = await stack.firstAdmin.get(uppercaseIdUrl);
  expect(attachment.status()).toBe(200);
  expect(await attachment.body()).toEqual(contents);
  expect(attachment.headers()["content-disposition"]).toMatch(/^attachment; .*filename\*=UTF-8''/);
  expect(attachment.headers()["cache-control"]).toBe("no-store");
  const write = {
    headers: { Origin: "https://outside.example", "Content-Type": "application/octet-stream" },
    data: contents,
  };
  expect((await stack.firstAdmin.post(`${filesUrl}?name=test.bin`, write)).status()).toBe(403);
  expect(
    (
      await stack.firstAdmin.post(`${filesUrl}?name=%2Ftest.bin`, {
        ...write,
        headers: { ...write.headers, Origin: stack.origin },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await stack.firstAdmin.post(`${filesUrl}?name=large.bin`, {
        headers: { "Content-Type": "application/octet-stream" },
        data: Buffer.alloc(25 * 1024 * 1024 + 1),
      })
    ).status(),
  ).toBe(413);

  await row.getByRole("button", { name: "Delete", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Delete file?" });
  await expect(dialog).toContainText(name);
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("File deleted.")).toBeVisible();
  await expect(page.getByText("No files yet.")).toBeVisible();
  expect((await stack.firstAdmin.get(contentUrl)).status()).toBe(404);
});
