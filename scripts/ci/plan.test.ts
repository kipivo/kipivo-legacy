import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { devDependencies, packageManager } from "../../package.json";
import { ROOT } from "../internal/root";
import { smokeCommands } from "../smoke/targets";
import {
  ciTasks,
  fullPlan,
  jobs,
  planForCanaryPush,
  planForNextPush,
  planFromArgs,
  planWorkingTree,
} from "./plan";
import { validateResults } from "./result";

type Plan = ReturnType<typeof planFromArgs>;
type WorkspaceFixture = [path: string, name: string, dependencies: string[]];

const selected = (plan: Plan) => ["check", ...jobs.filter((job) => plan[job])];

describe("CI selection", () => {
  const workspaces: WorkspaceFixture[] = [
    ["packages/ui", "@kipivo/ui", ["@kipivo/shared"]],
    ["packages/shared", "@kipivo/shared", []],
    ["packages/admin", "@kipivo/admin", []],
    ["packages/auth", "@kipivo/auth", ["@kipivo/db", "@kipivo/env"]],
    ["packages/contract", "@kipivo/contract", []],
    ["packages/orpc", "@kipivo/orpc", ["@kipivo/auth", "@kipivo/contract", "@kipivo/core"]],
    ["packages/core", "@kipivo/core", []],
    ["packages/db", "@kipivo/db", []],
    ["packages/env", "@kipivo/env", []],
    ["packages/i18n", "@kipivo/i18n", []],
    ["packages/workbench", "@kipivo/workbench", []],
    ["packages/cache", "@kipivo/cache", []],
    ["packages/storage", "@kipivo/storage", []],
    ["packages/runtime", "@kipivo/runtime", []],
    ["apps/storybook", "storybook", ["@kipivo/ui"]],
    ["apps/docs", "docs", ["@kipivo/ui"]],
    ["apps/desktop", "desktop", ["@kipivo/i18n", "@kipivo/ui", "@kipivo/workbench"]],
    [
      "apps/web",
      "web",
      [
        "@kipivo/ui",
        "@kipivo/i18n",
        "@kipivo/workbench",
        "@kipivo/admin",
        "@kipivo/auth",
        "@kipivo/contract",
        "@kipivo/orpc",
        "@kipivo/runtime",
        "docs",
      ],
    ],
    [
      "apps/api",
      "api",
      ["@kipivo/admin", "@kipivo/auth", "@kipivo/cache", "@kipivo/orpc", "@kipivo/storage"],
    ],
    ["apps/cli", "kipivo", ["@kipivo/runtime"]],
    ["apps/mobile", "mobile", []],
    ["tests/e2e", "@kipivo/e2e", ["@kipivo/cache", "@kipivo/orpc", "@kipivo/storage"]],
    ["scripts", "kpdev", []],
  ];
  let directory: string;
  let base: string;
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim();

  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "kipivo-ci-selection-"));
    git("init", "--quiet");
    git("config", "user.name", "CI test");
    git("config", "user.email", "ci@example.test");
    const writeJson = (path: string, value: unknown) =>
      writeFileSync(join(directory, path), JSON.stringify(value));
    writeJson("package.json", {
      name: "fixture",
      workspaces: ["apps/*", "packages/*", "tests/*", "scripts"],
      packageManager,
      devDependencies: { turbo: devDependencies.turbo },
    });
    copyFileSync(join(ROOT, "turbo.json"), join(directory, "turbo.json"));
    const lockWorkspaces = workspaces.map(([path, name, dependencies]) => {
      mkdirSync(join(directory, path), { recursive: true });
      const source = join(ROOT, path, "package.json");
      const { scripts } = existsSync(source)
        ? (JSON.parse(readFileSync(source, "utf8")) as { scripts?: Record<string, string> })
        : { scripts: {} };
      const manifest = {
        name,
        scripts,
        dependencies: Object.fromEntries(dependencies.map((dep) => [dep, "workspace:*"])),
      };
      writeJson(`${path}/package.json`, manifest);
      const config = join(ROOT, path, "turbo.json");
      if (existsSync(config)) copyFileSync(config, join(directory, path, "turbo.json"));
      return [path, { name, dependencies: manifest.dependencies }];
    });
    writeJson("bun.lock", {
      lockfileVersion: 2,
      workspaces: { "": { name: "fixture" }, ...Object.fromEntries(lockWorkspaces) },
      packages: Object.fromEntries(
        workspaces.map(([path, name]) => [name, [`${name}@workspace:${path}`]]),
      ),
    });
    writeFileSync(join(directory, "apps/web/old.ts"), "export const a = 1;\n");
    writeFileSync(join(directory, "apps/cli/deleted.ts"), "delete\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "Base workspace graph");
    base = git("rev-parse", "HEAD");
  });
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  function commitInputs(paths: string[]) {
    for (const path of paths) {
      mkdirSync(dirname(join(directory, path)), { recursive: true });
      writeFileSync(join(directory, path), "\n", { flag: "a" });
    }
    git("add", ".");
    git("commit", "--quiet", "-m", "Change plan inputs");
    return git("rev-parse", "HEAD");
  }

  function planFor(paths: string[], options?: Parameters<typeof planFromArgs>[1]) {
    git("checkout", "--quiet", "--detach", base);
    commitInputs(paths);
    const previous = process.cwd();
    try {
      process.chdir(directory);
      return planFromArgs(["--base", base, "--head", "HEAD"], options);
    } finally {
      process.chdir(previous);
    }
  }

  test("canary pushes cover the divergence and carry failed and cancelled changes forward", async () => {
    git("checkout", "--quiet", "--detach", base);
    const first = commitInputs(["apps/web/src/routes/(public)/index.tsx"]);
    const failed = commitInputs(["apps/api/src/index.ts"]);
    const cancelled = commitInputs(["apps/mobile/src/app/index.tsx"]);
    const head = commitInputs([".railway/topology/compose.yml", "README.md"]);
    git("checkout", "--quiet", "--detach", base);
    const next = commitInputs(["apps/cli/src/index.ts"]);
    git("update-ref", "refs/remotes/origin/next", next);
    git("checkout", "--quiet", "--detach", head);

    const push = (head_sha: string, conclusion = "success") => ({
      head_sha,
      conclusion,
      event: "push",
      head_branch: "canary",
    });
    const newerRuns = [push(head), push(cancelled, "cancelled"), push(failed, "failure")];
    const requests: Record<string, string>[] = [];
    let pages = [newerRuns];
    let status = 200;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const url = new URL(request.url);
        requests.push(Object.fromEntries(url.searchParams));
        const page = Number(url.searchParams.get("page"));
        return Response.json(
          { workflow_runs: pages[page - 1] },
          {
            status,
            headers:
              page < pages.length ? { link: `<${url.origin}${url.pathname}>; rel="next"` } : {},
          },
        );
      },
    });
    const previous = process.cwd();
    try {
      process.chdir(directory);
      const env = {
        GITHUB_API_URL: server.url.origin,
        GITHUB_REPOSITORY: "fixture/project",
        GITHUB_SHA: head,
        GITHUB_TOKEN: "test-token",
      };

      const initial = await planForCanaryPush(env);
      expect(initial.baseline).toBe(base);
      expect(initial.base).toBe(base);
      expect(selected(initial)).toEqual([
        "check",
        "ui",
        "mobile",
        "auth",
        "e2e",
        "web-e2e",
        "web-ui",
        "web-image",
        "api-image",
      ]);
      expect(initial.topology).toBe(false);

      pages = [
        [...newerRuns, push(next)],
        [push(first), push(base)],
      ];
      const later = await planForCanaryPush(env);
      expect(later.baseline).toBe(first);
      expect(later.base).toBe(first);
      expect(selected(later)).toEqual(["check", "mobile", "auth", "e2e", "api-image"]);
      expect(later.topology).toBe(false);
      expect(requests).toEqual(
        ["1", "1", "2"].map((page) => ({
          branch: "canary",
          event: "push",
          status: "success",
          per_page: "100",
          page,
        })),
      );

      pages = [[push(next)]];
      const rewritten = await planForCanaryPush(env);
      expect(rewritten).toEqual(
        fullPlan("No successful canary CI ancestor available", true, false),
      );

      status = 403;
      expect(await planForCanaryPush(env)).toEqual(
        fullPlan("Cannot verify canary CI history", true, false),
      );

      git("update-ref", "-d", "refs/remotes/origin/next");
      status = 200;
      pages = [[]];
      expect(await planForCanaryPush(env)).toEqual(
        fullPlan("Cannot find a common commit with origin/next", true, false),
      );
    } finally {
      server.stop(true);
      process.chdir(previous);
    }
  });

  test("documentation is check only, including mixed workspace README and AGENTS changes", () => {
    expect(
      selected(
        planFor([
          "README.md",
          "docs/testing.md",
          "apps/web/README.md",
          "apps/web/AGENTS.md",
          "apps/desktop/AGENTS.md",
        ]),
      ),
    ).toEqual(["check"]);
    expect(
      selected(planFor(["docs/testing.md", "apps/mobile/README.md", "apps/storybook/src/test.ts"])),
    ).toEqual(["check", "ui"]);
    expect(selected(planFor(["apps/mobile/README.md", "packages/shared/input.ts"]))).toEqual([
      "check",
      "ui",
      "desktop",
      "auth",
      "web-e2e",
      "web-ui",
      "web-image",
      "docs-image",
    ]);
  });
  test("Turbo selects the affected admin directory consumers", () => {
    expect(selected(planFor(["packages/admin/src/directory.ts"]))).toEqual([
      "check",
      "ui",
      "auth",
      "e2e",
      "web-e2e",
      "web-ui",
      "web-image",
      "api-image",
    ]);
  });
  test.each([
    "packages/ui/src/button.tsx",
    "packages/ui/src/icons.tsx",
    "packages/shared/input.ts",
  ])("Turbo follows %s to its transitive UI, Desktop, Web, and Docs consumers", (path) => {
    expect(selected(planFor([path]))).toEqual([
      "check",
      "ui",
      "desktop",
      "auth",
      "web-e2e",
      "web-ui",
      "web-image",
      "docs-image",
    ]);
  });
  test.each(["cache", "storage"])("Turbo selects the %s resource consumers", (resource) => {
    const plan = planFor([`packages/${resource}/src/factory.ts`]);
    expect(selected(plan)).toEqual(["check", "auth", "e2e", "api-image"]);
    expect(plan.reasons.e2e).toEqual([ciTasks.e2e]);
  });
  test.each([
    "packages/auth/src/errors.ts",
    "packages/auth/src/native/contract.ts",
    "packages/orpc/src/client/index.ts",
    "packages/orpc/src/client/errors.ts",
    "packages/contract/src/index.ts",
  ])("Turbo selects Web and API jobs for %s", (path) => {
    expect(selected(planFor([path]))).toEqual([
      "check",
      "ui",
      "auth",
      "e2e",
      "web-e2e",
      "web-ui",
      "web-image",
      "api-image",
    ]);
  });
  test.each([
    "packages/auth/src/factory.ts",
    "packages/auth/src/session.ts",
    "packages/auth/src/native/plugin.ts",
    "packages/db/src/schema.ts",
    "packages/orpc/src/index.ts",
    "packages/orpc/src/procedures/accounts.ts",
    "packages/orpc/src/session.ts",
    "packages/core/src/access.ts",
  ])("Turbo selects API jobs for server-only changes to %s", (path) => {
    expect(selected(planFor([path]))).toEqual(["check", "auth", "e2e", "api-image"]);
  });
  test("i18n message changes select only i18n consumers", () => {
    expect(selected(planFor(["packages/i18n/messages/zh-CN.json"]))).toEqual([
      "check",
      "ui",
      "desktop",
      "auth",
      "web-e2e",
      "web-ui",
      "web-image",
    ]);
  });
  test("special inputs union with Turbo's scopes without expanding unrelated jobs", () => {
    expect(
      selected(
        planFor([
          "scripts/cmds/run.ts",
          "scripts/cmds/runner.ts",
          "scripts/cmds/turbo.ts",
          "scripts/kpdev.test.ts",
        ]),
      ),
    ).toEqual(["check"]);
    expect(
      selected(
        planFor(["scripts/check/workspace-lint.ts", "scripts/check/workspace-lint.test.ts"]),
      ),
    ).toEqual(["check"]);
    const plan = planFor(["apps/web/Dockerfile", "apps/storybook/package.json"]);
    expect(selected(plan)).toEqual(["check", "ui", "web-image"]);
    expect(plan.images).toEqual([{ app: "web", dockerfile: "apps/web/Dockerfile" }]);
    expect(selected(planFor(["assets/logo.svg", "apps/cli/src/index.ts"]))).toEqual([
      "check",
      "ui",
      "cli",
      "desktop",
      "auth",
      "web-e2e",
      "web-ui",
      "web-image",
      "docs-image",
    ]);
    for (const path of [".dockerignore", "scripts/smoke/image-files.sh"]) {
      expect(selected(planFor([path]))).toEqual([
        "check",
        "web-image",
        "api-image",
        "gateway-image",
        "docs-image",
      ]);
    }
  });
  test.each([
    ["apps/web/Dockerfile", "web-image"],
    ["apps/docs/Dockerfile", "docs-image"],
    ["scripts/smoke/web.ts", "web-image"],
    ["scripts/smoke/api-image.ts", "api-image"],
    ["scripts/smoke/turbo.ts", "cli"],
    [".railway/gateway/Dockerfile", "gateway-image"],
    [".railway/gateway/Caddyfile", "gateway-image"],
    [".railway/gateway/future-config.json", "gateway-image"],
    ["scripts/smoke/compose.ts", "gateway-image"],
    ["scripts/smoke/cli.sh", "cli"],
  ])("%s selects only %s alongside check", (path, job) => {
    expect(selected(planFor([path]))).toEqual(["check", job]);
  });
  test("docs content and shared smoke checks select both images that serve docs", () => {
    const content = planFor(["apps/docs/content/docs/quickstart.mdx"]);
    expect(content["docs-image"]).toBe(true);
    expect(content["web-image"]).toBe(true);
    for (const path of ["scripts/smoke/docs.ts", "scripts/smoke/http-image.ts"]) {
      expect(selected(planFor([path]))).toEqual(["check", "web-image", "docs-image"]);
    }
  });
  test("public site configuration selects the Web and Docs images", () => {
    expect(selected(planFor(["packages/shared/src/site.ts"]))).toEqual([
      "check",
      "web-image",
      "docs-image",
    ]);
  });
  test.each([
    "scripts/kpdev.ts",
    "scripts/cmds/smoke.ts",
    "scripts/internal/execute.ts",
    "scripts/internal/task-commands.ts",
    "scripts/internal/root.ts",
    "scripts/internal/smoke-process.ts",
    "scripts/smoke/targets.ts",
  ])("%s selects CLI, image, and topology checks", (path) => {
    const plan = planFor([path]);
    expect(selected(plan)).toEqual([
      "check",
      "cli",
      "web-image",
      "api-image",
      "gateway-image",
      "docs-image",
    ]);
    expect(plan.topology).toBe(true);
  });
  test("local planning picks up committed, staged and untracked workspace changes", () => {
    git("checkout", "--quiet", "--detach", base);
    writeFileSync(join(directory, "apps/cli/branch.ts"), "export {};\n");
    git("add", "apps/cli/branch.ts");
    git("commit", "--quiet", "-m", "Change the CLI on this branch");
    const staged = "apps/web/staged.ts";
    const untracked = "apps/docs/untracked.ts";
    writeFileSync(join(directory, staged), "export {};\n");
    git("add", staged);
    writeFileSync(join(directory, untracked), "export {};\n");
    const status = git("status", "--porcelain");
    const previous = process.cwd();
    try {
      process.chdir(directory);
      const local = planWorkingTree(base);
      expect(local.cli).toBe(true);
      expect(local.images.map(({ app }) => app)).toEqual(["web", "docs"]);
      expect(local.topology).toBe(false);
      expect(planFromArgs(["--base", base, "--head", "HEAD"]).images).toEqual([]);
      expect(git("status", "--porcelain")).toBe(status);
    } finally {
      process.chdir(previous);
      git("restore", "--staged", staged);
      rmSync(join(directory, staged));
      rmSync(join(directory, untracked));
    }
  });
  test("local smoke plan outputs selected targets and all required builds as JSON", () => {
    const entry = join(ROOT, "scripts/smoke/changed.ts");
    const smokePlan = (...args: string[]) =>
      execFileSync(process.execPath, [entry, "plan", "--base", base, ...args], {
        cwd: directory,
        encoding: "utf8",
      });

    git("checkout", "--quiet", "--detach", base);
    expect(JSON.parse(smokePlan("--json"))).toEqual({ base, targets: [], images: [] });

    const web = "apps/web/Dockerfile";
    const topology = ".railway/topology/compose.yml";
    planFor([web, topology]);
    expect(JSON.parse(smokePlan("--json"))).toEqual({
      base,
      targets: [
        { name: "web", reasons: [web] },
        { name: "topology", reasons: [topology] },
      ],
      images: [
        { app: "web", dockerfile: web },
        { app: "api", dockerfile: "apps/api/Dockerfile" },
        { app: "gateway", dockerfile: ".railway/gateway/Dockerfile" },
        { app: "docs", dockerfile: "apps/docs/Dockerfile" },
      ],
    });
    expect(smokePlan()).toBe(
      `Smoke plan from ${base.slice(0, 12)}\n  web: ${web}\n  topology: ${topology} (builds web, api, gateway, docs)\n`,
    );
  });
  test("gateway inputs union with workspace selections and Railway IaC remains shared", () => {
    expect(selected(planFor([".railway/gateway/Caddyfile", "apps/cli/src/index.ts"]))).toEqual([
      "check",
      "cli",
      "web-e2e",
      "gateway-image",
    ]);
    expect(selected(planFor([".railway/railway.ts"]))).toEqual(["check", ...jobs]);
  });
  test("next adds hosted images only when a deployment input changes", () => {
    const options = { useRailwayBuilds: true };
    const apiSpec = "tests/e2e/specs/integration/api.spec.ts";
    const apiOnly = planFor([apiSpec], options);
    expect(selected(apiOnly)).toEqual(["check", "e2e"]);
    expect(apiOnly.topology).toBe(false);

    const webDockerfile = "apps/web/Dockerfile";
    const mixed = planFor([apiSpec, webDockerfile], options);
    expect(selected(mixed)).toEqual(["check", "e2e", "web-image", "api-image"]);
    expect(mixed.reasons["api-image"]).toEqual([apiSpec]);
    expect(mixed.reasons["web-image"]).toEqual([webDockerfile]);
    expect(mixed.reasons.topology).toEqual(["Image checks selected"]);
  });
  test("Turbo selects the Web and CLI consumers of runtime", () => {
    const plan = planFor(["packages/runtime/src/local/connection.ts"]);
    expect(selected(plan)).toEqual([
      "check",
      "ui",
      "cli",
      "auth",
      "web-e2e",
      "web-ui",
      "web-image",
    ]);
    expect(plan.reasons["web-e2e"]).toEqual([ciTasks["web-e2e"]]);
  });
  test("entry points select their declared jobs", () => {
    expect(selected(planFor(["apps/web/src/routes/(public)/index.tsx"]))).toEqual([
      "check",
      "ui",
      "auth",
      "web-e2e",
      "web-ui",
      "web-image",
    ]);
    expect(selected(planFor(["apps/api/src/index.ts"]))).toEqual([
      "check",
      "auth",
      "e2e",
      "api-image",
    ]);
    expect(selected(planFor(["tests/e2e/playwright.config.ts"]))).toEqual([
      "check",
      "auth",
      "e2e",
      "web-e2e",
      "web-ui",
      "api-image",
    ]);
    expect(selected(planFor(["tests/e2e/specs/ui/workspace-nav.spec.ts"]))).toEqual([
      "check",
      "web-ui",
    ]);
    expect(selected(planFor(["tests/e2e/specs/integration/api.spec.ts"]))).toEqual([
      "check",
      "e2e",
      "api-image",
    ]);
    expect(selected(planFor(["tests/e2e/specs/journeys/landing.spec.ts"]))).toEqual([
      "check",
      "web-e2e",
    ]);
    expect(selected(planFor(["apps/cli/src/index.ts"]))).toEqual(["check", "cli", "web-e2e"]);
    expect(selected(planFor(["apps/mobile/src/app/index.tsx"]))).toEqual(["check", "mobile"]);
    for (const path of [
      "apps/desktop/src/routes/index.tsx",
      "apps/desktop/src-tauri/src/auth.rs",
      "Cargo.toml",
      "Cargo.lock",
      "crates/runner/src/lib.rs",
    ]) {
      expect(selected(planFor([path]))).toEqual(["check", "desktop"]);
    }
    expect(selected(planFor(["packages/workbench/src/store.ts"]))).toEqual([
      "check",
      "ui",
      "desktop",
      "auth",
      "web-e2e",
      "web-ui",
      "web-image",
    ]);
  });
  test("shared and unmapped inputs conservatively select the full suite", () => {
    for (const path of [
      ".github/workflows/ci.yml",
      "scripts/ci/install-turbo.sh",
      "bun.lock",
      "package.json",
      "apps/unknown/a.ts",
      "packages/deleted/a.ts",
      "apps/new/a.ts",
      "apps/new/README.md",
    ]) {
      expect(selected(planFor([path]))).toEqual(["check", ...jobs]);
    }
    expect(planFor([".github/workflows/ci.yml"]).reasons.ui).toEqual([
      "Repository input changed: .github/workflows/ci.yml",
    ]);
    expect(planFor(["bun.lock"]).reasons.ui).toEqual(["Repository input changed: bun.lock"]);
  });
  test("full mode skips Git and Turbo, and a missing ref falls back to all jobs", () => {
    expect(selected(planFromArgs(["--full"]))).toEqual(["check", ...jobs]);
    expect(selected(planFromArgs(["--base", "nonexistent", "--head", "HEAD"]))).toEqual([
      "check",
      ...jobs,
    ]);
  });
  test("replay uses the committed head graph even when the checkout and its manifests differ", () => {
    git("checkout", "--quiet", "--detach", base);
    writeFileSync(join(directory, "packages/ui/button.ts"), "export const button = 1;\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "Change a shared UI component");
    const head = git("rev-parse", "HEAD");
    const manifestPath = join(directory, "apps/web/package.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      dependencies: Record<string, string>;
    };
    const removeUIDependency = () => {
      delete manifest.dependencies["@kipivo/ui"];
      writeFileSync(manifestPath, JSON.stringify(manifest));
    };
    removeUIDependency();
    git("add", ".");
    git("commit", "--quiet", "-m", "Remove Web dependency on UI");
    const previous = process.cwd();
    try {
      process.chdir(directory);
      const args = ["--base", base, "--head", head];
      const expected = [
        "check",
        "ui",
        "desktop",
        "auth",
        "web-e2e",
        "web-ui",
        "web-image",
        "docs-image",
      ];
      expect(selected(planFromArgs(args))).toEqual(expected);
      const nextPlan = planFromArgs(args, { useRailwayBuilds: true });
      expect(selected(nextPlan)).toEqual(["check", "ui", "desktop", "auth", "web-e2e", "web-ui"]);
      expect(nextPlan.base).toBe(base);
      expect(nextPlan.images).toEqual([]);

      git("checkout", "--quiet", "--detach", head);
      removeUIDependency();
      expect(selected(planFromArgs(args))).toEqual(expected);
    } finally {
      git("restore", "apps/web/package.json");
      process.chdir(previous);
    }
  });
  test("Turbo scopes renames across workspaces and deletions against the merge base", () => {
    git("checkout", "--quiet", "--detach", base);
    renameSync(join(directory, "apps/web/old.ts"), join(directory, "apps/storybook/new.ts"));
    rmSync(join(directory, "apps/cli/deleted.ts"));
    git("add", ".");
    git("commit", "--quiet", "-m", "Move and delete");
    const head = git("rev-parse", "HEAD");
    git("checkout", "--quiet", "--detach", base);
    writeFileSync(join(directory, "unrelated"), "base moved\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "Target branch moved");
    const previous = process.cwd();
    try {
      process.chdir(directory);
      const plan = planFromArgs(["--base", git("rev-parse", "HEAD"), "--head", head]);
      expect(selected(plan)).toEqual([
        "check",
        "ui",
        "cli",
        "auth",
        "web-e2e",
        "web-ui",
        "web-image",
      ]);
      expect(plan.reasons.ui).toEqual([ciTasks.ui]);
      expect(plan.reasons["web-e2e"]).toEqual([ciTasks["web-e2e"]]);
    } finally {
      process.chdir(previous);
    }
  });
});

describe("next push baseline", () => {
  test("uses the latest successful ancestor and includes changes from failed pushes", async () => {
    const previous = process.cwd();
    const dir = mkdtempSync(join(tmpdir(), "kipivo-ci-baseline-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
    const commit = (file: string, message: string) => {
      const path = join(dir, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, `${message}\n`);
      git("add", file);
      git("commit", "--quiet", "-m", message);
      return git("rev-parse", "HEAD");
    };
    let server: ReturnType<typeof Bun.serve> | undefined;
    try {
      git("init", "--quiet");
      git("config", "user.name", "CI test");
      git("config", "user.email", "ci@example.test");
      const older = commit("README.md", "Repository baseline");
      const unrelated = commit("README.md", "Push on previous next history");
      git("checkout", "--quiet", "--detach", older);
      const baseline = commit("scripts/smoke/api-image.ts", "Latest verified next push");
      const failed = commit("apps/web/Dockerfile", "Failed Web image check");
      const head = commit("README.md", "Documentation follow-up");
      const run = (
        head: string,
        options: { conclusion?: string; event?: string; head_branch?: string } = {},
      ) => ({
        head_sha: head,
        conclusion: "success",
        event: "push",
        head_branch: "next",
        ...options,
      });
      const requests: [path: string, query: Record<string, string>][] = [];
      server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(request) {
          const url = new URL(request.url);
          requests.push([url.pathname, Object.fromEntries(url.searchParams)]);
          if (url.searchParams.get("page") === "1") {
            return Response.json(
              {
                workflow_runs: [
                  run(head),
                  run(unrelated),
                  run(failed, { conclusion: "failure" }),
                  run(failed, { event: "workflow_dispatch" }),
                  run(failed, { head_branch: "main" }),
                ],
              },
              { headers: { link: `<${url.origin}${url.pathname}?page=2>; rel="next"` } },
            );
          }
          return Response.json({ workflow_runs: [run(baseline), run(older)] });
        },
      });

      process.chdir(dir);
      const env = {
        GITHUB_API_URL: server.url.origin,
        GITHUB_REPOSITORY: "fixture/project",
        GITHUB_SHA: head,
        GITHUB_TOKEN: "test-token",
      };
      const plan = await planForNextPush(env);
      expect(plan.baseline).toBe(baseline);
      expect(selected(plan)).toEqual(["check", "web-image"]);
      expect(requests).toEqual(
        ["1", "2"].map((page) => [
          "/repos/fixture/project/actions/workflows/ci.yml/runs",
          { branch: "next", event: "push", status: "success", per_page: "100", page },
        ]),
      );

      git("checkout", "--quiet", "--detach", baseline);
      const ciHead = commit(".github/workflows/ci.yml", "Change CI configuration");
      const ciPlan = await planForNextPush({ ...env, GITHUB_SHA: ciHead });
      expect(ciPlan.baseline).toBe(baseline);
      expect(selected(ciPlan)).toEqual([
        "check",
        "ui",
        "cli",
        "mobile",
        "desktop",
        "auth",
        "e2e",
        "web-e2e",
        "web-ui",
      ]);
      expect(ciPlan.images).toEqual([]);
      expect(ciPlan.base).toBe("");

      git("checkout", "--quiet", "--detach", baseline);
      const topologyPath = ".railway/topology/compose.yml";
      const topologyHead = commit(topologyPath, "Change the topology Compose configuration");
      const topology = await planForNextPush({ ...env, GITHUB_SHA: topologyHead });
      expect(topology.topology).toBe(true);
      expect(topology.images).toEqual([]);
      expect(topology.reasons.topology).toEqual([topologyPath]);
    } finally {
      server?.stop(true);
      process.chdir(previous);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test.each([200, 403])(
    "runs all jobs when Actions cannot provide a baseline (HTTP %i)",
    async (status) => {
      const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: () => Response.json({ workflow_runs: [] }, { status }),
      });
      try {
        const plan = await planForNextPush({
          GITHUB_API_URL: server.url.origin,
          GITHUB_REPOSITORY: "fixture/project",
          GITHUB_SHA: "1".repeat(40),
          GITHUB_TOKEN: "test-token",
        });
        expect(selected(plan)).toEqual(["check", ...jobs]);
        expect(plan.reasons.ui).toEqual(["No successful next CI ancestor available"]);
      } finally {
        server.stop(true);
      }
    },
  );
});

describe("CI result", () => {
  const RESULT_JOBS = [
    "changes",
    "check",
    "ui",
    "cli",
    "mobile",
    "desktop",
    "auth",
    "e2e",
    "web-e2e",
    "images",
  ] as const;
  const results = (plan: Plan) =>
    Object.fromEntries(
      RESULT_JOBS.map((job) => [
        job,
        {
          result:
            job === "changes" ||
            job === "check" ||
            (job === "images" ? plan.images.length : plan[job])
              ? "success"
              : "skipped",
        },
      ]),
    );
  test("empty image matrix and only planned skips pass", () => {
    const plan = planFromArgs(["--base", "HEAD", "--head", "HEAD"]);
    expect(plan.images).toEqual([]);
    expect(() => validateResults(plan, results(plan))).not.toThrow();
  });
  test("selected jobs cannot skip, fail, or cancel", () => {
    const plan = fullPlan("test");
    for (const job of RESULT_JOBS) {
      for (const result of ["skipped", "failure", "cancelled"]) {
        expect(() => validateResults(plan, { ...results(plan), [job]: { result } })).toThrow();
      }
    }
  });
  test("core Web journeys gate CI while boundary Web UI E2E is advisory", () => {
    const workflow = Bun.YAML.parse(
      readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8"),
    ) as {
      jobs: Record<
        string,
        {
          "continue-on-error"?: boolean;
          if?: string;
          env?: Record<string, string>;
          steps?: { run?: string }[];
          needs?: string[];
        }
      >;
    };
    const web = workflow.jobs["web-e2e"];
    expect(web["continue-on-error"]).toBeUndefined();
    expect(web.if).toBe("needs.changes.outputs.web-e2e == 'true'");
    const webUi = workflow.jobs["web-ui"];
    expect(webUi["continue-on-error"]).toBe(true);
    expect(webUi.if).toBe("needs.changes.outputs.web-ui == 'true'");
    const authUi = workflow.jobs["auth-ui"];
    expect(authUi["continue-on-error"]).toBe(true);
    expect(authUi.if).toBe("needs.changes.outputs.auth == 'true'");
    expect(workflow.jobs.ui["continue-on-error"]).toBeUndefined();
    expect(smokeCommands.cli).toContain(ciTasks.cli);
    for (const [job, task] of Object.entries(ciTasks)) {
      expect(workflow.jobs[job].env?.TURBO_SCM_BASE).toBe("${{ needs.changes.outputs.base }}");
      const command = job === "cli" ? "kpdev smoke cli" : `turbo run '${task}'`;
      const run = workflow.jobs[job].steps?.find((step) => step.run?.includes(command));
      expect(run?.run).toContain("--affected");
    }
    expect(workflow.jobs.result.needs).toContain("ui");
    expect(workflow.jobs.result.needs).toContain("desktop");
    expect(workflow.jobs.result.needs).toContain("e2e");
    expect(workflow.jobs.result.needs).toContain("web-e2e");
    expect(workflow.jobs.result.needs).not.toContain("web-ui");
    expect(workflow.jobs.result.needs).not.toContain("auth-ui");
  });
  test("canary pushes use the affected planner and leave production topology on next", () => {
    const workflow = Bun.YAML.parse(
      readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8"),
    ) as {
      on: { push: { branches: string[] } };
      jobs: {
        changes: {
          permissions: Record<string, string>;
          steps: { id?: string; if?: string; env?: Record<string, string>; run?: string }[];
        };
        check: { steps: { run?: string }[] };
        topology: { if: string };
      };
    };
    expect(workflow.on.push.branches).toEqual(["main", "next", "canary"]);
    expect(workflow.jobs.check.steps).toContainEqual({ run: "kpdev check" });
    const { changes, topology } = workflow.jobs;
    expect(changes.permissions).toEqual({ actions: "read", contents: "read" });
    expect(changes.steps.find((step) => step.run?.includes("install-turbo.sh"))?.if).toContain(
      "github.ref == 'refs/heads/canary'",
    );
    const planner = changes.steps.find((step) => step.id === "plan");
    expect(planner?.env?.GITHUB_TOKEN).toContain("github.ref == 'refs/heads/canary'");
    expect(planner?.run).toContain('[ "$GITHUB_REF" = refs/heads/canary ]');
    expect(planner?.run).toContain("bun scripts/ci/plan.ts --canary");
    expect(topology.if).toContain("github.ref == 'refs/heads/next'");
    expect(topology.if).not.toContain("canary");
  });
  test("invalid plan and unexpected unselected executions fail", () => {
    const plan = planFromArgs(["--base", "HEAD", "--head", "HEAD"]);
    expect(() => validateResults(null, results(plan))).toThrow();
    expect(() =>
      validateResults({ ...plan, images: fullPlan("test").images }, results(plan)),
    ).toThrow();
    expect(() => validateResults(plan, { ...results(plan), ui: { result: "success" } })).toThrow();
  });
});
