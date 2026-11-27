import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { devDependencies, packageManager } from "../../package.json";
import { ROOT } from "../internal/root";
import { smokeCommands } from "../smoke/targets";
import { ciTasks, fullPlan, imageDefinitions, jobs, planFromArgs, planWorkingTree } from "./plan";
import { tasks as smokeTasks } from "../turbo.json";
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
    ["apps/cli", "kipivo", []],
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
    git("add", ".");
    git("commit", "--quiet", "-m", "Base workspace graph");
    base = git("rev-parse", "HEAD");
  });
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  function planFor(paths: string[]) {
    git("checkout", "--quiet", "--detach", base);
    for (const path of paths) {
      mkdirSync(dirname(join(directory, path)), { recursive: true });
      writeFileSync(join(directory, path), "\n", { flag: "a" });
    }
    git("add", ".");
    git("commit", "--quiet", "-m", "Change plan inputs");
    const previous = process.cwd();
    try {
      process.chdir(directory);
      return planFromArgs(["--base", base, "--head", "HEAD"]);
    } finally {
      process.chdir(previous);
    }
  }

  test("docs changes only require check", () => {
    expect(selected(planFor(["README.md", "docs/testing.md", "apps/web/AGENTS.md"]))).toEqual([
      "check",
    ]);
  });

  test.each([
    ["apps/storybook/src/example.ts", ["ui"]],
    ["apps/mobile/src/app/index.tsx", ["mobile"]],
    ["scripts/smoke/cli.ts", ["cli"]],
    ["apps/desktop/src-tauri/src/auth.rs", ["desktop"]],
    ["crates/cli/src/main.rs", ["cli", "web-e2e"]],
    ["crates/runner/src/store.rs", ["cli", "desktop", "web-e2e"]],
    ["Cargo.lock", ["cli", "desktop", "web-e2e"]],
    [
      "packages/runtime/src/runs.ts",
      ["ui", "auth-api", "auth", "auth-ui", "web-e2e", "web-ui", "web-image"],
    ],
    ["tests/e2e/specs/journeys/landing.spec.ts", ["web-e2e"]],
    ["tests/e2e/specs/ui/workspace-nav.spec.ts", ["web-ui"]],
    ["tests/e2e/specs/integration/api.spec.ts", ["e2e", "api-image"]],
    ["tests/e2e/specs/integration/auth-api.spec.ts", ["auth-api"]],
    ["tests/e2e/specs/integration/email-jobs.spec.ts", ["auth-api"]],
    ["tests/e2e/specs/journeys/auth-session.spec.ts", ["auth"]],
    ["tests/e2e/specs/ui/auth-edge.spec.ts", ["auth-ui"]],
    ["tests/e2e/specs/ui/auth-devices.spec.ts", ["auth-ui"]],
    ["tests/e2e/fixtures/auth-stack.ts", ["auth-api", "auth", "auth-ui"]],
    ["apps/api/src/index.ts", ["auth-api", "auth", "auth-ui", "e2e", "api-image"]],
    ["packages/auth/src/server.ts", ["auth-api", "auth", "auth-ui", "e2e", "api-image"]],
    ["scripts/kpdev.ts", ["cli"]],
    [
      "scripts/internal/smoke-process.ts",
      ["cli", "web-image", "api-image", "gateway-image", "docs-image"],
    ],
    ["scripts/smoke/changed.ts", []],
    [
      "packages/shared/input.ts",
      [
        "ui",
        "desktop",
        "auth-api",
        "auth",
        "auth-ui",
        "web-e2e",
        "web-ui",
        "web-image",
        "docs-image",
      ],
    ],
  ])("selects affected consumers of %s", (path, expected) => {
    expect(selected(planFor([path]))).toEqual(["check", ...expected]);
  });

  test("image inputs retain their scope alongside workspace changes", () => {
    const dockerfile = "apps/web/Dockerfile";
    const imageOnly = planFor([dockerfile]);
    expect(selected(imageOnly)).toEqual(["check", "web-image"]);
    expect(imageOnly.reasons["web-image"]).toEqual(["kpdev#ci:image:web"]);
    expect(selected(planFor([dockerfile, "apps/storybook/src/example.ts"]))).toEqual([
      "check",
      "ui",
      "web-image",
    ]);
    expect(planFor([".dockerignore"]).images).toEqual(Object.values(imageDefinitions));
  });

  test("topology inputs select topology and preserve other affected jobs", () => {
    const compose = ".railway/topology/compose.yml";
    const plan = planFor([compose, ".railway/gateway/Caddyfile", "apps/mobile/src/app/index.tsx"]);
    expect(plan.reasons.topology).toEqual(["kpdev#ci:topology"]);
    expect(plan.topology).toBe(true);
    expect(selected(plan)).toEqual(["check", "mobile", "gateway-image"]);
  });

  test.each([".github/workflows/ci.yml", "bun.lock", "apps/unknown/example.ts"])(
    "%s triggers the full suite",
    (path) => {
      const plan = planFor([path]);
      expect(selected(plan)).toEqual(["check", ...jobs]);
      expect(plan.topology).toBe(true);
      expect(plan.base).toBe("");
    },
  );

  test("full mode and invalid refs select the full suite", () => {
    expect(planFromArgs(["--full"])).toEqual(fullPlan("Full run requested"));
    for (const ref of ["not-a-ref", "0".repeat(40)]) {
      const plan = planFromArgs(["--base", ref, "--head", "HEAD"]);
      expect(selected(plan)).toEqual(["check", ...jobs]);
      expect(plan.reasons.ui?.[0]).toContain("Cannot reliably select jobs");
      expect(plan.base).toBe("");
    }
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
      expect(local.base).toBe(base);
      expect(git("status", "--porcelain")).toBe(status);
    } finally {
      process.chdir(previous);
      git("restore", "--staged", staged);
      rmSync(join(directory, staged));
      rmSync(join(directory, untracked));
    }
  });
});

describe("CI result", () => {
  const RESULT_JOBS = [
    "changes",
    "check",
    "cli-build",
    "ui",
    "cli",
    "mobile",
    "desktop",
    "auth-api",
    "auth",
    "e2e",
    "web-e2e",
    "images",
  ] as const;
  const results = (plan: Plan) => {
    const selection = {
      ...plan,
      changes: true,
      "cli-build": plan.cli || plan["web-e2e"],
      images: plan.images.length > 0,
    };
    return Object.fromEntries(
      RESULT_JOBS.map((job) => [job, { result: selection[job] ? "success" : "skipped" }]),
    );
  };
  test("empty image matrix and only planned skips pass", () => {
    const plan = planFromArgs(["--base", "HEAD", "--head", "HEAD"]);
    expect(plan.images).toEqual([]);
    expect(() => validateResults(plan, results(plan))).not.toThrow();
  });
  test.each(["cli", "web-e2e"] as const)(
    "the %s suite alone requires a successful CLI build",
    (job) => {
      const plan = { ...planFromArgs(["--base", "HEAD", "--head", "HEAD"]), [job]: true };
      const needs = results(plan);
      expect(() => validateResults(plan, needs)).not.toThrow();
      expect(() => validateResults(plan, { ...needs, "cli-build": { result: "skipped" } })).toThrow(
        "cli-build",
      );
    },
  );
  test("selected jobs cannot skip, fail, or cancel", () => {
    const plan = fullPlan("test");
    for (const job of RESULT_JOBS) {
      for (const result of ["skipped", "failure", "cancelled"]) {
        expect(() => validateResults(plan, { ...results(plan), [job]: { result } })).toThrow();
      }
    }
  });
  test("invalid plan and unexpected unselected executions fail", () => {
    const plan = planFromArgs(["--base", "HEAD", "--head", "HEAD"]);
    expect(() => validateResults(null, results(plan))).toThrow();
    expect(() =>
      validateResults({ ...plan, images: fullPlan("test").images }, results(plan)),
    ).toThrow();
    for (const job of ["ui", "auth-api", "auth", "cli-build"]) {
      expect(() =>
        validateResults(plan, { ...results(plan), [job]: { result: "success" } }),
      ).toThrow();
    }
  });
});

test("workflow jobs and smoke tasks agree with the planner", () => {
  const workflow = Bun.YAML.parse(readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8")) as {
    jobs: Record<
      string,
      {
        "continue-on-error"?: boolean;
        if?: string;
        env?: Record<string, string>;
        outputs?: Record<string, string>;
        steps?: { run?: string; uses?: string; with?: Record<string, string> }[];
        needs?: string | string[];
        strategy?: { "fail-fast"?: boolean; matrix: string | { shard: number[] } };
      }
    >;
  };
  const producer = workflow.jobs["cli-build"];
  expect(producer.needs).toBe("changes");
  expect(producer.if).toBe(
    "needs.changes.outputs.cli == 'true' || needs.changes.outputs.web-e2e == 'true'",
  );
  const artifact = producer.steps?.find((step) =>
    step.uses?.startsWith("actions/upload-artifact@"),
  )?.with;
  expect(artifact?.name).toBeTruthy();
  expect(artifact?.path).toBe("apps/cli/dist/kipivo.node");
  for (const job of ["cli", "web-e2e"]) {
    const consumer = workflow.jobs[job];
    expect(consumer.if).toBe(`needs.changes.outputs.${job} == 'true'`);
    expect([consumer.needs].flat().sort()).toEqual(["changes", "cli-build"]);
    const download = consumer.steps?.find((step) =>
      step.uses?.startsWith("actions/download-artifact@"),
    );
    expect(download?.with?.name).toBe(artifact?.name);
    expect(download?.with?.path).toBe("apps/cli/dist");
    const commands = consumer.steps?.flatMap((step) => step.run?.split("\n") ?? []) ?? [];
    const suite =
      job === "cli"
        ? "bun run kpdev smoke cli --only"
        : `bun run turbo run '${ciTasks["web-e2e"]}' --only`;
    expect(commands).toContain(suite);
    if (job === "web-e2e") {
      // The prebuilt CLI satisfies one dependency. Web still needs its generated i18n.
      const prepareWeb = commands.indexOf("bun run turbo run 'web#transit'");
      expect(prepareWeb).toBeGreaterThanOrEqual(0);
      expect(prepareWeb).toBeLessThan(commands.indexOf(suite));
    }
  }
  const web = workflow.jobs["web-e2e"];
  expect(web["continue-on-error"]).toBeUndefined();
  const webUi = workflow.jobs["web-ui"];
  expect(webUi["continue-on-error"]).toBe(true);
  expect(webUi.if).toBe("needs.changes.outputs.web-ui == 'true'");
  const auth = workflow.jobs.auth;
  expect(auth.strategy).toBeUndefined();
  expect(auth.steps?.find((step) => step.run?.includes(ciTasks.auth))?.run).not.toContain(
    "--shard",
  );
  const authApi = workflow.jobs["auth-api"];
  expect(workflow.jobs.changes.outputs?.["auth-api"]).toBe("${{ steps.plan.outputs.auth-api }}");
  expect(authApi.if).toBe("needs.changes.outputs.auth-api == 'true'");
  expect(authApi.steps?.some((step) => step.uses === "./.github/actions/setup-playwright")).toBe(
    false,
  );
  const authUi = workflow.jobs["auth-ui"];
  expect(authUi["continue-on-error"]).toBe(true);
  expect(authUi.if).toBe("needs.changes.outputs.auth-ui == 'true'");
  expect(workflow.jobs.changes.outputs?.["auth-ui"]).toBe("${{ steps.plan.outputs.auth-ui }}");
  expect(workflow.jobs.ui["continue-on-error"]).toBeUndefined();
  expect(smokeCommands.cli).toContain(ciTasks.cli);
  for (const [job, task] of Object.entries(ciTasks)) {
    if (job === "cli" || job === "web-e2e") continue;
    expect(workflow.jobs[job].env?.TURBO_SCM_BASE).toBe("${{ needs.changes.outputs.base }}");
    const run = workflow.jobs[job].steps?.find((step) => step.run?.includes(`turbo run '${task}'`));
    expect(run?.run).toContain("--affected");
  }
  for (const { app, dockerfile } of Object.values(imageDefinitions)) {
    const inputs = smokeTasks[`ci:image:${app}`].inputs;
    expect(inputs.some((input) => new Bun.Glob(input).match(`$TURBO_ROOT$/${dockerfile}`))).toBe(
      true,
    );
  }
  expect(workflow.jobs.images.strategy?.matrix).toContain("needs.changes.outputs.images");
  expect(workflow.jobs.result.needs).toEqual(
    expect.arrayContaining(["auth-api", "auth", "web-e2e", "cli-build"]),
  );
  expect(workflow.jobs.result.needs).not.toContain("web-ui");
  expect(workflow.jobs.result.needs).not.toContain("auth-ui");
  expect(devDependencies).not.toHaveProperty("kpdev");
});
