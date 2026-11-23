import { m } from "@kipivo/i18n/messages";
import { expect, it } from "vitest";
import en from "../messages/en.json" with { type: "json" };
import zh from "../messages/zh-CN.json" with { type: "json" };

// Setup-specific copy and English Storybook examples use the base locale.
const englishOnly = new Set([
  "setupDocumentTitle",
  "setupHeading",
  "setupIntro",
  "setupSubmit",
  "setupBusy",
  "setupFailed",
  "setupUnavailable",
  "setupCheckAgain",
  "storybookActionRuns",
  "storybookQueuedChecks",
]);

interface MessageFile {
  $schema?: string;
  [id: string]: unknown;
}

function ids(messages: MessageFile): string[] {
  return Object.keys(messages).filter((id) => id !== "$schema");
}

it("every English message has a Chinese translation", () => {
  const translated = new Set(ids(zh));
  const missing = ids(en).filter((id) => !englishOnly.has(id) && !translated.has(id));
  expect(missing).toEqual([]);
});

it("Chinese adds no messages beyond the English catalog", () => {
  const english = new Set(ids(en));
  expect(ids(zh).filter((id) => !english.has(id))).toEqual([]);
});

it("keeps English-only surfaces out of the Chinese catalog", () => {
  for (const id of englishOnly) {
    expect(ids(en)).toContain(id);
    expect(ids(zh)).not.toContain(id);
  }
});

it.each([en, zh])("never ships an empty message", (catalog) => {
  for (const [id, value] of Object.entries(catalog)) {
    if (id === "$schema") continue;
    if (typeof value === "string") {
      expect(value.trim(), id).not.toBe("");
      continue;
    }
    expect(value, id).toEqual(expect.any(Array));
    expect(value, id).not.toHaveLength(0);
    for (const { match } of value) {
      const variants = Object.values(match);
      expect(variants, id).not.toHaveLength(0);
      for (const variant of variants) {
        expect(variant.trim(), id).not.toBe("");
      }
    }
  }
});

it.each([
  [0, 0, "0 tasks", "<count>0 of 0</count> tasks complete"],
  [0, 1, "1 task", "<count>0 of 1</count> task complete"],
  [1, 2, "2 tasks", "<count>1 of 2</count> tasks complete"],
])("formats workbench counts for %i of %i completed tasks", (done, total, count, complete) => {
  expect(m.workbenchTaskCount({ count: total }, { locale: "en" })).toBe(count);
  expect(m.workbenchTasksComplete({ done, total }, { locale: "en" })).toBe(complete);
  expect(m.workbenchTaskCount({ count: total }, { locale: "zh-CN" })).toBe(`${total} 项任务`);
  expect(m.workbenchTasksComplete({ done, total }, { locale: "zh-CN" })).toBe(
    `已完成 <count>${done}/${total}</count> 项任务`,
  );
});
