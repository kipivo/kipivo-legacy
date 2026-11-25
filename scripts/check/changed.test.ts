import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { planChangedChecks } from "./changed";

function repository(
  verify: (
    cwd: string,
    write: (file: string, value: string) => void,
    git: (...args: string[]) => string,
  ) => void,
) {
  const cwd = mkdtempSync(join(tmpdir(), "kipivo-changed-"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const write = (file: string, value: string) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), value);
  };
  try {
    git("init", "-q");
    git("config", "user.email", "kipivo@example.test");
    git("config", "user.name", "Kipivo tests");
    git("config", "core.hooksPath", "/dev/null");
    write("apps/web/package.json", '{"name":"web"}');
    write("apps/web/index.ts", "export {};");
    write("packages/db/package.json", '{"name":"@kipivo/db"}');
    write("packages/db/schema.ts", "export {};");
    git("add", ".");
    git("commit", "-qm", "baseline");
    verify(cwd, write, git);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("scopes local changes including staged edits reverted in the worktree and deleted files", () =>
  repository((cwd, write, git) => {
    expect(planChangedChecks(cwd)).toEqual({ files: [], workspaces: [], database: false });
    write("apps/web/index.ts", "export const staged = true;");
    git("add", "apps/web/index.ts");
    write("apps/web/index.ts", "export {};");
    expect(planChangedChecks(cwd)).toMatchObject({
      files: ["apps/web/index.ts"],
      workspaces: ["web"],
    });
    write("apps/web/new.ts", "export {};");
    rmSync(join(cwd, "packages/db/schema.ts"));
    expect(planChangedChecks(cwd)).toEqual({
      files: ["apps/web/index.ts", "apps/web/new.ts"],
      workspaces: ["@kipivo/db", "web"],
      database: true,
    });
  }));

test("includes committed changes against the requested base and expands shared or unmapped changes", () =>
  repository((cwd, write, git) => {
    const base = git("rev-parse", "HEAD");
    write("apps/web/index.ts", "export const committed = true;");
    git("commit", "-qam", "change");
    expect(planChangedChecks(cwd, base)).toMatchObject({ workspaces: ["web"] });
    expect(() => planChangedChecks(cwd, "no-such-ref")).toThrow("git failed");
    write("bun.lock", "changed");
    expect(planChangedChecks(cwd)).toHaveProperty("full");
    rmSync(join(cwd, "bun.lock"));
    write("packages/no-manifest/unknown.ts", "export {};");
    expect(planChangedChecks(cwd)).toHaveProperty("full");
  }));
