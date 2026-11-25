import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { registerAuthStack } from "../../fixtures/auth-stack";

const limitBytes = 8;
const stack = registerAuthStack({ objectStorage: true, fileQuotaBytes: limitBytes });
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
  await expect(page.getByText("0 B of 8 B used")).toBeVisible();

  await page.getByLabel("Choose a file").setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: contents,
  });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText("File uploaded.")).toBeVisible();
  await expect(page.getByText("5 B of 8 B used")).toBeVisible();

  await page.getByLabel("Choose a file").setInputFiles({
    name: "over-quota.bin",
    mimeType: "application/octet-stream",
    buffer: contents,
  });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Your file space is full.");
  await expect(page.getByText("5 B of 8 B used")).toBeVisible();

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
    expect(await outsideList.json()).toEqual({
      items: [],
      quota: { usedBytes: 0, reservedBytes: 0, limitBytes },
    });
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
  await expect(page.getByText("0 B of 8 B used")).toBeVisible();
  expect((await stack.firstAdmin.get(contentUrl)).status()).toBe(404);
});

test("parallel uploads cannot spend the same account quota twice", async () => {
  const responses = await Promise.all(
    ["first.bin", "second.bin"].map((filename) =>
      stack.firstAdmin.post(`${filesUrl}?name=${filename}`, {
        headers: { "Content-Type": "application/octet-stream" },
        data: contents,
      }),
    ),
  );
  expect(responses.map((response) => response.status()).sort()).toEqual([201, 409]);
  const created = (await responses.find((response) => response.status() === 201)!.json()) as {
    id: string;
  };
  try {
    expect(await responses.find((response) => response.status() === 409)!.json()).toMatchObject({
      code: "FILE_QUOTA_EXCEEDED",
    });
    expect(await (await stack.firstAdmin.get(filesUrl)).json()).toMatchObject({
      items: [{ id: created.id, size: contents.length }],
      quota: { usedBytes: contents.length, reservedBytes: 0, limitBytes },
    });
  } finally {
    await stack.firstAdmin.delete(`${filesUrl}/${created.id}`);
  }
});

test("a failed metadata write frees quota and leaves the uploaded object for cleanup", async () => {
  const sql = postgres(stack.database.url, { max: 1 });
  try {
    await sql`create function reject_file_in_quota_test() returns trigger language plpgsql as $$
      begin
        if new.name = 'rejected-metadata.bin' then raise exception 'file metadata rejected by test'; end if;
        return new;
      end;
    $$`;
    await sql`create trigger reject_file_in_quota_test before insert on personal_file
      for each row execute function reject_file_in_quota_test()`;
    const upload = (filename: string) =>
      stack.firstAdmin.post(`${filesUrl}?name=${filename}`, {
        headers: { "Content-Type": "application/octet-stream" },
        data: contents,
      });
    const rejected = await upload("rejected-metadata.bin");
    expect(rejected.status()).toBe(500);
    expect(await (await stack.firstAdmin.get(filesUrl)).json()).toEqual({
      items: [],
      quota: { usedBytes: 0, reservedBytes: 0, limitBytes },
    });
    const [orphan] = await sql<
      { id: string }[]
    >`select id from personal_file_upload where user_id is null`;
    expect(orphan?.id).toBeTruthy();
    await sql`update personal_file_upload set expires_at = now() - interval '1 second' where id = ${orphan.id}`;

    const retried = await upload("after-release.bin");
    expect(retried.status()).toBe(201);
    const { id } = (await retried.json()) as { id: string };
    expect((await stack.firstAdmin.delete(`${filesUrl}/${id}`)).status()).toBe(200);
    await expect
      .poll(
        async () => {
          const [pending] = await sql`
          select exists (select 1 from personal_file_upload where id = ${orphan.id}) as reserved,
                 exists (select 1 from pending_file_deletion where storage_key = ${`files/${orphan.id}`}) as queued
        `;
          return pending;
        },
        { timeout: 20_000 },
      )
      .toEqual({ reserved: false, queued: false });
  } finally {
    try {
      await sql`drop trigger if exists reject_file_in_quota_test on personal_file`;
      await sql`drop function if exists reject_file_in_quota_test()`;
    } finally {
      await sql.end();
    }
  }
});

test("legacy files and active reservations count even outside the visible file list", async () => {
  const { id: owner } = (await (await stack.firstAdmin.get("/api/v1/accounts/me")).json()) as {
    id: string;
  };
  const sql = postgres(stack.database.url, { max: 1 });
  const oldFiles = Array.from({ length: 101 }, (_, index) => ({
    id: randomUUID(),
    user_id: owner,
    name: `legacy-${index}.bin`,
    size: 1,
    created_at: new Date(),
  }));
  const reservation = randomUUID();
  const readQuota = async () => {
    const response = await stack.firstAdmin.get(filesUrl);
    expect(response.ok()).toBe(true);
    return response.json();
  };
  try {
    await sql`insert into personal_file ${sql(oldFiles, "id", "user_id", "name", "size", "created_at")}`;
    await sql`insert into personal_file_upload (id, user_id, size, expires_at)
      values (${reservation}, ${owner}, 2, now() + interval '5 minutes')`;
    const active = await readQuota();
    expect(active.items).toHaveLength(100);
    expect(active.quota).toEqual({ usedBytes: 101, reservedBytes: 2, limitBytes });
    await sql`update personal_file_upload set expires_at = now() - interval '1 second' where id = ${reservation}`;
    expect((await readQuota()).quota).toEqual({ usedBytes: 101, reservedBytes: 0, limitBytes });
  } finally {
    try {
      await sql`delete from personal_file_upload where id = ${reservation}`;
      await sql`delete from personal_file where id in ${sql(oldFiles.map((file) => file.id))}`;
    } finally {
      await sql.end();
    }
  }
});
