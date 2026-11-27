import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";

let root: string;

beforeAll(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "kipivo-kpdev-")));
  mkdirSync(join(root, "node_modules/.bin"), { recursive: true });
  for (const name of ["citty", "@commitlint/lint"]) {
    const destination = join(root, "node_modules", name);
    mkdirSync(dirname(destination), { recursive: true });
    symlinkSync(fileURLToPath(new URL("../", import.meta.resolve(name))), destination, "junction");
  }
  cpSync(fileURLToPath(new URL(".", import.meta.url)), join(root, "scripts"), {
    recursive: true,
    filter: (source) => {
      const name = basename(source);
      return name !== "node_modules" && !name.endsWith(".test.ts");
    },
  });
  chmodSync(join(root, "scripts/kpdev.ts"), 0o755);
  symlinkSync("../../scripts/kpdev.ts", join(root, "node_modules/.bin/kpdev"), "file");
  writeFileSync(
    join(root, "returning-task.mjs"),
    'process.execve = () => {}; await import("./scripts/kpdev.ts");\n',
  );
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      scripts: {
        build: "bun build-probe.mjs",
        "build:storybook": "echo build should not run through kpdev",
        task: "echo the workspace task command should take precedence",
        sample: "echo parent",
        "sample:child": "bun probe.mjs",
        prepare: "exit 1",
        kpdev: "exit 1",
      },
    }),
  );
  writeFileSync(
    join(root, "probe.mjs"),
    `
    console.log(JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2) }));
    process.exitCode = 23;
  `,
  );
  mkdirSync(join(root, "apps/cli/bin"), { recursive: true });
  copyFileSync(join(root, "probe.mjs"), join(root, "apps/cli/bin/kipivo.mjs"));
  writeFileSync(
    join(root, "build-probe.mjs"),
    `
    import { existsSync } from "node:fs";
    console.log(JSON.stringify(process.argv.slice(2)));
    if (existsSync("fail-build")) process.exitCode = 17;
  `,
  );
  mkdirSync(join(root, "tests/e2e"), { recursive: true });
  writeFileSync(
    join(root, "tests/e2e/package.json"),
    JSON.stringify({
      name: "@kipivo/e2e",
      scripts: {
        "test:e2e": "bun ../../probe.mjs test",
        "test:e2e:web": "bun ../../probe.mjs shared-web",
        playwright: "bun ../../probe.mjs playwright",
      },
    }),
  );
  writeFileSync(join(root, "tests/e2e/run-all.sh"), 'exec bun probe.mjs all "$@"\n');
  mkdirSync(join(root, "apps/storybook"), { recursive: true });
  writeFileSync(
    join(root, "apps/storybook/package.json"),
    JSON.stringify({
      scripts: {
        "test:stories": "bun ../../probe.mjs stories",
        "test:ui": "bun ../../probe.mjs ui",
        "test:ui:install": "bun ../../probe.mjs ui-install",
      },
    }),
  );
  writeFileSync(
    join(root, "node_modules/.bin/vp"),
    `#!/usr/bin/env bun
const args = process.argv.slice(2);
if (args.includes("--dry-run")) {
  if (args.includes("--filter=...@kipivo/e2e") && args.at(-1) === "workspace:test") {
    console.error('error: Task "workspace:test" not found');
    process.exitCode = 1;
  }
} else if (args.includes("--wait-for-signal")) {
  process.on("SIGINT", () => process.exit(0));
  process.on("SIGTERM", () => process.exit(0));
  setInterval(() => {}, 1000);
  console.log("ready");
} else {
  process.stdout.write([process.cwd(), ...args, ""].join("\\0"));
  process.exitCode = args.at(-1) === "workspace:typecheck" ? 0 : 23;
}
`,
    {
      mode: 0o755,
    },
  );
  for (const file of ["api-image.ts", "changed.ts", "compose.ts", "http-image.ts"]) {
    writeFileSync(join(root, "scripts/smoke", file), 'import "../../probe.mjs";\n');
  }
  writeFileSync(join(root, "scripts/smoke/unregistered.sh"), "exit 99\n");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

function invoke(command: string[]) {
  const result = Bun.spawnSync(command, {
    cwd: tmpdir(),
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, PATH: [dirname(process.execPath), process.env.PATH].join(delimiter) },
  });
  return { code: result.exitCode, out: result.stdout.toString(), err: result.stderr.toString() };
}

function runEntry(entry: string, args: string[]) {
  return invoke([process.execPath, join(root, entry), ...args]);
}

function run(...args: string[]) {
  return runEntry("scripts/kpdev.ts", args);
}

test("discovers root scripts and offers scoped help without running a task", () => {
  const result = run("sample", "--help");
  expect(result.code).toBe(0);
  expect(result.out).toContain("Run the sample:child task");
  expect(run("sample", "child", "--help").out).toMatch(/USAGE.+kpdev sample child/);
  expect(stripVTControlCharacters(result.out).match(/^USAGE /gm)).toHaveLength(1);
  const rootHelp = run("--help");
  expect(rootHelp.code).toBe(0);
  expect(rootHelp.out).toBe(run().out);
  expect(rootHelp.out).toContain("Compile installed catalogs and set up local Git hooks");
});

test("runs from the repo root and preserves flags, positional arguments and exit status", () => {
  const result = run("sample", "child", "--", "--grep", "two words", "$HOME");
  expect(result.code).toBe(23);
  expect(JSON.parse(result.out)).toEqual({ cwd: root, args: ["--grep", "two words", "$HOME"] });
  const withFlags = run("sample", "child", "--list", "--help");
  expect(withFlags.code).toBe(23);
  expect(JSON.parse(withFlags.out).args).toEqual(["--list", "--help"]);
  const helpArgument = run("sample", "child", "--", "--help");
  expect(helpArgument.code).toBe(23);
  expect(JSON.parse(helpArgument.out).args).toEqual(["--help"]);
});

test("shows built-in check help without running the check suite", () => {
  const help = run("check", "--help");
  expect(help.code).toBe(0);
  expect(help.out).toContain("Run repository validation");
  expect(run("check", "-h").out).toBe(help.out);
});

test("changed checks pass only local paths and include downstream workspaces", () => {
  function git(...args: string[]) {
    const result = Bun.spawnSync(["git", ...args], { cwd: root });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
  }
  const scripts = ["oxfmt", "oxlint"];
  const manifest = join(root, "packages/shared/package.json");
  const e2eChange = join(root, "tests/e2e/changed.ts");
  try {
    mkdirSync(dirname(manifest), { recursive: true });
    writeFileSync(manifest, '{"name":"@kipivo/shared"}');
    writeFileSync(join(root, ".gitignore"), "/node_modules/\n");
    for (const name of scripts) {
      writeFileSync(
        join(root, "node_modules/.bin", name),
        `#!/usr/bin/env bun\nconsole.log(JSON.stringify([${JSON.stringify(name)}, ...process.argv.slice(2)]));\n`,
        { mode: 0o755 },
      );
    }
    git("init", "-q");
    git("-c", "core.hooksPath=/dev/null", "add", ".");
    git(
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "user.name=Kipivo",
      "-c",
      "user.email=test@example.test",
      "commit",
      "-qm",
      "Baseline",
    );
    expect(run("check", "--changed").out).toContain("No changes to check.");
    expect(run("smoke", "cli", "--affected")).toMatchObject({
      code: 0,
      out: "No changes affect CLI smoke tests.\n",
    });
    writeFileSync(join(root, "packages/shared/new.ts"), "export {};\n");
    const result = run("check", "--changed", "--base", "HEAD");
    expect(result.code, result.err).toBe(23);
    const [format, lint, tasks] = result.out.trim().split("\n");
    expect(JSON.parse(format)).toEqual([
      "oxfmt",
      "--check",
      "--no-error-on-unmatched-pattern",
      "--",
      "packages/shared/new.ts",
    ]);
    expect(JSON.parse(lint)).toEqual([
      "oxlint",
      "--deny-warnings",
      "--no-error-on-unmatched-pattern",
      "--",
      "packages/shared/new.ts",
    ]);
    expect(tasks.split("\0")).toEqual([
      root,
      "run",
      "--filter=...@kipivo/shared",
      "workspace:typecheck",
      root,
      "run",
      "--filter=...@kipivo/shared",
      "workspace:test",
      "",
    ]);

    rmSync(join(root, "packages/shared/new.ts"));
    writeFileSync(e2eChange, "export {};\n");
    const e2eOnly = run("check", "--changed", "--base", "HEAD");
    expect(e2eOnly.code, e2eOnly.err).toBe(0);
    expect(e2eOnly.out.split("\n")[2].split("\0")).toEqual([
      root,
      "run",
      "--filter=...@kipivo/e2e",
      "workspace:typecheck",
      "No test task is defined for the selected workspaces.",
    ]);
  } finally {
    rmSync(e2eChange, { force: true });
    rmSync(join(root, ".git"), { recursive: true, force: true });
    rmSync(join(root, ".gitignore"), { force: true });
    rmSync(dirname(manifest), { recursive: true, force: true });
    for (const name of scripts) rmSync(join(root, "node_modules/.bin", name), { force: true });
  }
});

test("shows i18n help for the command and its subcommands without running them", () => {
  const help = run("i18n", "--help");
  expect(help.code).toBe(0);
  expect(help.out).toContain("compile");
  expect(help.out).toContain("check");
  expect(run("i18n").out).toBe(help.out);
  for (const name of ["compile", "check"]) {
    const sub = run("i18n", name, "--help");
    expect(sub.code).toBe(0);
    expect(sub.out).toContain(`kpdev i18n ${name}`);
  }
});

test("skips an unavailable i18n workspace only when requested", () => {
  expect(run("i18n", "compile", "--if-installed").code).toBe(0);
  expect(run("i18n", "compile").code).not.toBe(0);
});

test("prepare is available in a checkout without optional install tools", () => {
  expect(run("prepare", "--help").out).toContain("kpdev prepare");
  expect(run("prepare").code).toBe(0);
});

test("commit lint handles nested help and message paths relative to the repository", () => {
  const help = run("commit", "lint", "--help");
  expect(help.code).toBe(0);
  expect(help.out).toContain("kpdev commit lint");
  expect(help.out).toContain("--edit");

  const file = "commit message.txt";
  writeFileSync(join(root, file), "fix(e2e): preserve commit checks\n");
  expect(run("commit", "lint", "--edit", file)).toMatchObject({ code: 0, err: "" });
  writeFileSync(join(root, file), "invalid commit message\n");
  expect(run("commit", "lint", "--edit", file)).toMatchObject({
    code: 1,
    err: expect.stringContaining("invalid commit message"),
  });
});

test("only runs the selected task when the subprocess returns", () => {
  const child = runEntry("returning-task.mjs", ["sample", "child"]);
  expect(child.code).toBe(23);
  expect(JSON.parse(child.out)).toEqual({ cwd: root, args: [] });
  expect(run("sample")).toMatchObject({ code: 0, out: "parent\n" });
});

test("runs workspace tests and still exposes Storybook tasks under kpdev test", () => {
  const help = run("test", "--help");
  expect(help).toMatchObject({
    code: 0,
    out: expect.stringContaining("auth|e2e|resources|stories|ui"),
  });
  expect(run("test", "e2e", "--help")).toMatchObject({
    code: 0,
    out: expect.stringContaining("kpdev test e2e all|install|ui"),
  });
  const defaultUnit = run("test");
  expect(defaultUnit.code).toBe(23);
  expect(defaultUnit.out.split("\0")).toEqual([root, "run", "--recursive", "workspace:test", ""]);
  const unit = run("test", "--filter", "mobile", "--", "--bail");
  expect(unit.code).toBe(23);
  expect(unit.out.split("\0")).toEqual([
    root,
    "run",
    "--filter",
    "mobile",
    "workspace:test",
    "--bail",
    "",
  ]);
  expect(run("test", "--", "--filter", "unit case").out.split("\0")).toEqual([
    root,
    "run",
    "--recursive",
    "workspace:test",
    "--filter",
    "unit case",
    "",
  ]);
  for (const [words, task] of [
    [["stories"], "stories"],
    [["ui"], "ui"],
    [["ui", "install"], "ui-install"],
  ] as const) {
    const storybook = run("test", ...words, "--", "--list");
    expect(storybook.code).toBe(23);
    expect(JSON.parse(storybook.out)).toEqual({
      cwd: join(root, "apps/storybook"),
      args: [task, "--list"],
    });
  }
});

test("exposes E2E at the top level with the full suite as its default", () => {
  const help = run("e2e", "--help");
  expect(help.code).toBe(0);
  expect(help.out).toContain("kpdev e2e all|core|install|ui");
  const full = run("e2e");
  expect(full.code).toBe(23);
  expect(JSON.parse(full.out).args).toEqual(["all"]);
  expect(run("e2e", "--workers=1")).toEqual(run("test", "e2e", "all", "--workers=1"));
  expect(run("e2e", "all")).toEqual(full);
  expect(run("e2e", "core", "--grep", "two words")).toEqual(
    run("test", "e2e", "--grep", "two words"),
  );
  expect(run("e2e", "ui", "--", "--list")).toEqual(run("test", "e2e", "ui", "--list"));
  expect(run("e2e", "install", "--only-shell")).toEqual(
    run("test", "e2e", "install", "--only-shell"),
  );
});

test("runs the focused Playwright projects with their existing build filters", () => {
  const args = ["--grep", "two words"];
  for (const [words, filters, options] of [
    [["e2e"], ["--filter=api", "--filter=kipivo"], ["--project=api", "--project=web-journeys"]],
    [
      ["auth"],
      ["--filter=web", "--filter=api"],
      ["--project=auth-api", "--project=auth", "--project=auth-ui", "--workers=3"],
    ],
    [["resources"], ["--filter=api"], ["--project=resources"]],
    [["e2e", "ui"], null, ["--project=web-ui"]],
  ] as const) {
    const result = run("test", ...words, ...args);
    expect(run("test", ...words, "--", ...args)).toEqual(result);
    expect(result.code).toBe(23);
    const entry = words[0] === "e2e" ? "shared-web" : "test";
    const playwright = { cwd: join(root, "tests/e2e"), args: [entry, ...options, ...args] };
    expect(
      result.out
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ).toEqual(filters ? [filters, playwright] : [playwright]);
  }
});

test("forwards the Playwright install and full-suite arguments and stops on a failed build", () => {
  const install = run("test", "e2e", "install", "--only-shell");
  expect(install.code).toBe(23);
  expect(JSON.parse(install.out)).toEqual({
    cwd: join(root, "tests/e2e"),
    args: ["playwright", "install", "chromium", "--only-shell"],
  });
  const all = run("test", "e2e", "all", "--project=api");
  expect(all.code).toBe(23);
  expect(JSON.parse(all.out)).toEqual({ cwd: root, args: ["all", "--project=api"] });

  const failureMarker = join(root, "fail-build");
  writeFileSync(failureMarker, "");
  try {
    const failure = run("test", "e2e");
    expect(failure.code).toBe(17);
    expect(JSON.parse(failure.out)).toEqual(["--filter=api", "--filter=kipivo"]);
  } finally {
    rmSync(failureMarker);
  }
});

test("runs a public script by its exact name and hands off the remaining arguments", () => {
  const help = run("run", "--help");
  expect(help.code).toBe(0);
  expect(help.out).toMatch(/USAGE.+kpdev run.+SCRIPT/);
  expect(help.out).toContain("--list");
  expect(run("run")).toMatchObject({ code: 0, out: help.out });
  const result = run("run", "sample:child", "two words", "--grep", "$HOME", "--help", "--list");
  expect(result.code).toBe(23);
  expect(JSON.parse(result.out)).toEqual({
    cwd: root,
    args: ["two words", "--grep", "$HOME", "--help", "--list"],
  });
  expect(JSON.parse(run("run", "sample:child", "--", "--help").out).args).toEqual(["--help"]);
  for (const script of ["build", "prepare", "task", "missing", "smoke:plan"]) {
    expect(run("run", script)).toMatchObject({ code: 1, err: expect.stringContaining(script) });
  }
});

test("lists only root scripts and rejects built-in test tasks by script name", () => {
  const result = run("run", "--list");
  expect(result.code).toBe(0);
  expect(result.out.trim().split("\n")).toEqual(["sample", "sample:child"]);
  for (const name of ["test", "test:e2e", "test:stories", "test:ui:install"]) {
    expect(run("run", name)).toMatchObject({
      code: 1,
      err: expect.stringContaining(`Unknown repository script "${name}"`),
    });
  }
  expect(run("run", "--list", "task").code).toBe(1);
  expect(run("run", "sample:chlid")).toMatchObject({
    code: 1,
    err: expect.stringContaining('Did you mean "sample:child"?'),
  });
  expect(run("run", "unrelated").err).toContain("Run kpdev run --list.");
});

test("the installed entry resolves its checkout when invoked from elsewhere", () => {
  const child = invoke([
    join(root, "node_modules/.bin/kpdev"),
    "sample",
    "child",
    "--",
    "two words",
  ]);
  expect(child.code).toBe(23);
  expect(JSON.parse(child.out)).toEqual({ cwd: root, args: ["two words"] });
});

test.each([
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const)(
  "CLI smoke reports %s even when its task handles it and exits successfully",
  async (signal, status) => {
    const child = Bun.spawn(
      [
        process.execPath,
        join(root, "scripts/smoke/tasks.ts"),
        "kipivo#ci:cli",
        "--",
        "--wait-for-signal",
      ],
      { cwd: tmpdir(), stdout: "pipe", stderr: "inherit" },
    );
    const reader = child.stdout.getReader();
    try {
      const { value } = await reader.read();
      expect(new TextDecoder().decode(value)).toBe("ready\n");
      child.kill(signal);
      expect(await child.exited).toBe(status);
    } finally {
      reader.releaseLock();
      if (child.exitCode === null) child.kill("SIGTERM");
      await child.exited;
    }
  },
);

test("forwards runner subcommands to the product CLI", () => {
  const runner = run("runner", "serve", "--port", "0");
  expect(runner.code).toBe(23);
  expect(JSON.parse(runner.out).args).toEqual(["serve", "--port", "0"]);
  expect(JSON.parse(run("runner", "run", "check", "--help").out).args).toEqual([
    "run",
    "check",
    "--help",
  ]);
});

test("normalizes runner flags and keeps task arguments after the workspace task", () => {
  const args = ["build", "--filter=web", "--", "--mode", "local test"];
  const build = run("task", ...args);
  expect(build.code).toBe(23);
  expect(build.out.split("\0")).toEqual([
    root,
    "run",
    "--filter=web",
    "workspace:build",
    "--mode",
    "local test",
    "",
  ]);
  expect(runEntry("returning-task.mjs", ["task", ...args])).toMatchObject({
    code: 23,
    out: build.out,
  });
  expect(run("task", "build").out.split("\0")).toEqual([
    root,
    "run",
    "--recursive",
    "workspace:build",
    "",
  ]);
  expect(run("task", "--json").out.split("\0")).toEqual([root, "run", "--json", ""]);
  expect(run("task", "web#ci:ui", "--ignore-depends-on").out.split("\0")).toEqual([
    root,
    "run",
    "--ignore-depends-on",
    "web#workspace:ci:ui",
    "",
  ]);
  expect(run("task", "@kipivo/i18n#compile:production").out.split("\0")).toEqual([
    root,
    "run",
    "@kipivo/i18n#compile:production",
    "",
  ]);
  const help = run().out;
  expect(help).toContain("Run Vite+ workspace tasks");
  expect(help).not.toContain("`build`");
  for (const buildArgs of [["build"], ["build", "storybook"], ["build:storybook"]]) {
    const result = run(...buildArgs);
    expect(result.code).toBe(1);
    expect(result.err).toContain("Unknown command");
  }
});

test("scopes standard workspace tasks with a positional package name", () => {
  const build = run("task", "build", "web", "--no-cache", "--", "--mode", "local test");
  expect(build.code).toBe(23);
  expect(build.out.split("\0")).toEqual([
    root,
    "run",
    "--filter=web",
    "--fail-if-no-match",
    "--no-cache",
    "workspace:build",
    "--mode",
    "local test",
    "",
  ]);

  const typecheck = run("task", "typecheck", "@kipivo/ui");
  expect(typecheck.code).toBe(0);
  expect(typecheck.out.split("\0")).toEqual([
    root,
    "run",
    "--filter=@kipivo/ui",
    "--fail-if-no-match",
    "workspace:typecheck",
    "",
  ]);
});

test("runs smoke targets directly and passes through the supplied tag", () => {
  const help = run("smoke", "--help");
  expect(help.out).toContain("Smoke target to run");
  const api = run("smoke", "api", "example:local");
  expect(api.code).toBe(23);
  expect(JSON.parse(api.out)).toEqual({ cwd: root, args: ["example:local"] });
  expect(JSON.parse(run("smoke", "gateway", "example:local").out).args).toEqual([
    "gateway",
    "example:local",
  ]);
  expect(JSON.parse(run("smoke", "topology").out).args).toEqual(["topology"]);
  const web = run("smoke", "web", "--", "example:local");
  expect(web.code).toBe(23);
  expect(JSON.parse(web.out)).toEqual({ cwd: root, args: ["web", "example:local"] });
  const cli = run("smoke", "cli", "--affected");
  expect(cli.code).toBe(23);
  expect(cli.out.split("\0")).toEqual([root, "run", "kipivo#workspace:ci:cli", ""]);
  expect(run("smoke", "unregistered")).toMatchObject({
    code: 1,
    err: expect.stringContaining('Unknown smoke target "unregistered"'),
  });
});

test("shows shared smoke help and forwards options for the selected target", () => {
  const help = run("smoke", "plan", "--help");
  expect(help.code).toBe(0);
  expect(help.out).toMatch(/USAGE.+kpdev smoke.+TARGET/);
  expect(help.out).toContain("--base");
  expect(help.out).toContain("--build");
  expect(help.out).toContain("--json");
  expect(run("smoke", "changed", "--help").out).toBe(help.out);

  const plan = run("smoke", "plan", "--base", "HEAD");
  expect(plan.code).toBe(23);
  expect(JSON.parse(plan.out)).toEqual({ cwd: root, args: ["plan", "--base", "HEAD"] });
  expect(JSON.parse(run("smoke", "plan", "--json").out).args).toEqual(["plan", "--json"]);
  const changed = run("smoke", "changed", "--build", "--base=origin/next");
  expect(changed.code).toBe(23);
  expect(JSON.parse(changed.out).args).toEqual(["changed", "--build", "--base=origin/next"]);
});

test("rejects unknown tasks, including typos below a known task", () => {
  const result = run("sample", "child", "typo");
  expect(result.code).toBe(1);
  expect(result.err).toContain("Unknown command");
  expect(run("test", "missing", "--help").code).toBe(1);
  for (const command of ["help", "smoke:plan", "task:build"]) {
    expect(run(command)).toMatchObject({
      code: 1,
      err: expect.stringContaining("Unknown command"),
    });
  }
});

test("clean previews and removes only ignored outputs at known paths", () => {
  const git = (...args: string[]) => invoke(["git", "-C", root, ...args]);
  const outputs = [
    ".DS_Store",
    "node_modules/.vite/task-cache/artifact",
    "target/release/kipivo",
    "apps/desktop/dist/index.html",
    "apps/cli/dist/kipivo",
    "apps/web[old]/.output/server/index.mjs",
    "apps/web/dist/bundle.js",
    "packages/old/.vitest/results.log",
    "apps/desktop/src-tauri/gen/schemas/desktop-schema.json",
    "tests/e2e/test-results/report.json",
  ];
  const tracked = "apps/web/dist/tracked.txt";
  const kept = [
    tracked,
    ".env.local",
    "apps/web/.env",
    "apps/web/node_modules/.bin/tool",
    "node_modules/.vite/deps/vite.js",
    "packages/i18n/generated/messages.js",
    "local.sqlite",
    "notes.txt",
  ];
  for (const path of [...outputs, ...kept]) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "");
  }
  copyFileSync(new URL("../.gitignore", import.meta.url), join(root, ".gitignore"));
  expect(git("init", "--quiet").code).toBe(0);
  expect(git("add", "--force", "--", tracked).code).toBe(0);

  const preview = run("clean", "--dry-run");
  expect(preview.code).toBe(0);
  expect(preview.out).toContain("apps/web/dist/bundle.js");
  expect(preview.out).toContain("apps/web[old]/.output/");
  expect(preview.out).toContain("node_modules/.vite/task-cache/");
  expect(preview.out).not.toContain("node_modules/.vite/deps");
  expect(run("clean", "--dr-run").code).toBe(1);
  for (const path of [...outputs, ...kept]) expect(existsSync(join(root, path))).toBe(true);

  expect(run("clean").code).toBe(0);
  for (const path of outputs) expect(existsSync(join(root, path))).toBe(false);
  for (const path of kept) expect(existsSync(join(root, path))).toBe(true);
  expect(run("clean", "-n")).toMatchObject({ code: 0, out: "" });
});
