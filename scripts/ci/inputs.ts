import { readFileSync } from "node:fs";
import { join } from "node:path";

const processInputs = ["scripts/internal/smoke-process.ts"];

const cliInputs = [
  ...processInputs,
  "scripts/cmds/runner.ts",
  "scripts/cmds/smoke.ts",
  "scripts/release/copy-cli.ts",
  "scripts/smoke/cli.ts",
  "scripts/smoke/targets.ts",
  "scripts/smoke/tasks.ts",
];

const cargoInputs = ["Cargo.toml", "Cargo.lock"];
const cliCargoInputs = [...cargoInputs, "crates/**"];
const logo = "assets/logo.svg";
const imageInputs = [...processInputs, ".dockerignore", "scripts/smoke/image-files.ts"];
const appImageInputs = [...imageInputs, "scripts/internal/docker-manifests.ts"];
const docsWebImageInputs = [
  ...appImageInputs,
  "scripts/smoke/http-image.ts",
  "scripts/smoke/web.ts",
  "scripts/smoke/docs.ts",
  "packages/shared/src/site.ts",
  logo,
];

const e2eInputs = [
  "fixtures/process.ts",
  "playwright.config.ts",
  "package.json",
  "tsconfig.json",
  "vite.config.ts",
];
const authInputs = [
  ...e2eInputs,
  "fixtures/auth-preload.mjs",
  "fixtures/auth-stack.ts",
  "fixtures/database.ts",
];
const webInputs = [
  ...e2eInputs,
  "fixtures/local-runs.ts",
  "fixtures/with-local-web.ts",
  "fixtures/workbench.ts",
];
const e2e = (paths: string[]) => paths.map((path) => `tests/e2e/${path}`);

const ciInputs = {
  ui: { workspaces: ["storybook", "web"], paths: [logo] },
  cli: { workspaces: ["kipivo"], paths: [...cliCargoInputs, ...cliInputs] },
  mobile: { workspaces: ["mobile"], paths: [] },
  desktop: {
    workspaces: ["desktop"],
    paths: [...cargoInputs, "crates/kipivo/**", "crates/runner/**", logo],
  },
  "auth-api": {
    workspaces: ["api", "web"],
    paths: [
      logo,
      ...e2e([
        ...authInputs,
        "specs/integration/auth-api.spec.ts",
        "specs/integration/email-jobs.spec.ts",
      ]),
    ],
  },
  auth: {
    workspaces: ["api", "web"],
    paths: [
      logo,
      ...e2e([...authInputs, "specs/journeys/setup.spec.ts", "specs/journeys/auth-*.spec.ts"]),
    ],
  },
  "auth-ui": {
    workspaces: ["api", "web"],
    paths: [logo, ...e2e([...authInputs, "specs/ui/auth-*.spec.ts"])],
  },
  e2e: {
    workspaces: ["api"],
    paths: [
      ...e2e([...e2eInputs, "fixtures/resources.ts", "specs/integration/{api,resources}.spec.ts"]),
    ],
  },
  "web-e2e": {
    workspaces: ["web", "kipivo"],
    paths: [
      logo,
      ...cliCargoInputs,
      "scripts/release/copy-cli.ts",
      ...e2e([
        ...webInputs,
        "fixtures/check.mjs",
        "specs/journeys/{landing,quickstart-copy,workbench,local-runs,not-found}.spec.ts",
      ]),
    ],
  },
  "web-ui": {
    workspaces: ["web"],
    paths: [
      logo,
      ...e2e([
        ...webInputs,
        "specs/ui/{layout-and-theme,workspace-nav,workbench-recovery}.spec.ts",
      ]),
    ],
  },
  "web-image": { workspaces: ["web"], paths: [...docsWebImageInputs, "apps/web/Dockerfile"] },
  "api-image": {
    workspaces: ["api"],
    paths: [
      ...appImageInputs,
      "apps/api/Dockerfile",
      "scripts/smoke/api-image.ts",
      ...e2e([
        "specs/integration/api.spec.ts",
        "fixtures/process.ts",
        "playwright.config.ts",
        "package.json",
      ]),
    ],
  },
  "gateway-image": {
    workspaces: [],
    paths: [...imageInputs, ".railway/gateway/**", "scripts/smoke/compose.ts"],
  },
  "docs-image": { workspaces: ["docs"], paths: [...docsWebImageInputs, "apps/docs/Dockerfile"] },
  topology: {
    workspaces: [],
    paths: [
      ...processInputs,
      ".railway/topology/**",
      "scripts/smoke/compose.ts",
      ".github/workflows/topology-smoke.yml",
    ],
  },
};

const e2eJobs = ["auth-api", "auth", "auth-ui", "e2e", "web-e2e", "web-ui", "api-image"] as const;
const jobWorkspaces = new Set(Object.values(ciInputs).flatMap((rule) => rule.workspaces));
const taskInfrastructure = new Set([
  "scripts/cmds/task.ts",
  "scripts/internal/execute.ts",
  "scripts/internal/root.ts",
  "scripts/internal/task-commands.ts",
  "scripts/internal/vite-task.ts",
  "scripts/kpdev.ts",
]);
const checkOnly = new Bun.Glob(
  "{README.md,docs/**/*.md,scripts/{kpdev.test.ts,smoke/changed.ts,check/workspace-lint.ts,check/workspace-lint.test.ts}}",
);
const workspaceOwner = /^(?:apps|packages|tests)\/[^/]+(?=\/)/;
const workspaceDocs = new Bun.Glob("{README.md,AGENTS.md}");
const generatedRoutes = "src/routeTree.gen.ts";
const ignoredInputs: Record<string, string[]> = {
  api: ["Dockerfile"],
  desktop: ["src-tauri/target/**", generatedRoutes],
  docs: ["Dockerfile", generatedRoutes],
  web: ["Dockerfile", generatedRoutes],
  "@kipivo/i18n": ["project.inlang/cache/**", "generated/**"],
};

const browserInputs: Record<string, { paths: string[]; dependencies: string[] }> = {
  "@kipivo/auth": {
    paths: [
      "src/errors.ts",
      "src/native/contract.ts",
      "src/oauth/scopes.ts",
      "package.json",
      "tsconfig.json",
      "vite.config.ts",
    ],
    dependencies: [],
  },
  "@kipivo/orpc": {
    paths: ["src/client/**", "package.json", "tsconfig.json", "vite.config.ts"],
    dependencies: ["@kipivo/contract"],
  },
};

type PackageManifest = {
  name?: string;
  workspaces?: string[] | { packages: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

const matches = (patterns: string[], path: string) =>
  patterns.some((pattern) => new Bun.Glob(pattern).match(path));

function readWorkspaces(cwd: string) {
  const read = (path: string) =>
    JSON.parse(readFileSync(join(cwd, path), "utf8")) as PackageManifest;
  const { workspaces } = read("package.json");
  const patterns = Array.isArray(workspaces) ? workspaces : workspaces?.packages;
  if (!patterns?.length) throw new Error("Missing workspace patterns");
  const manifests = new Set(
    patterns.flatMap((pattern) => [...new Bun.Glob(`${pattern}/package.json`).scanSync({ cwd })]),
  );
  const byDirectory = new Map<string, string>();
  const byName = new Map<string, { dependencies: string[] }>();
  for (const path of manifests) {
    const { name, dependencies, devDependencies, optionalDependencies, peerDependencies } =
      read(path);
    if (!name || byName.has(name)) throw new Error(`Invalid workspace name in ${path}`);
    const localDependencies = Object.keys({
      ...dependencies,
      ...devDependencies,
      ...optionalDependencies,
      ...peerDependencies,
    });
    byDirectory.set(path.slice(0, -"/package.json".length), name);
    byName.set(name, { dependencies: localDependencies });
  }
  return { byDirectory, byName };
}

type AffectedJobs = { full: string } | { jobs: (keyof typeof ciInputs)[] };

export function affectedJobs(cwd: string, paths: string[]): AffectedJobs {
  const { byDirectory, byName } = readWorkspaces(cwd);
  for (const name of jobWorkspaces) {
    if (!byName.has(name)) return { full: `Missing CI workspace: ${name}` };
  }
  const changes = new Map<string, string[]>();
  const pathJobs = new Set<keyof typeof ciInputs>();
  for (const path of paths) {
    if (taskInfrastructure.has(path)) return { full: `Repository input changed: ${path}` };
    let mapped = false;
    for (const [job, rule] of Object.entries(ciInputs)) {
      if (matches(rule.paths, path)) {
        pathJobs.add(job as keyof typeof ciInputs);
        mapped = true;
      }
    }
    const directory = workspaceOwner.exec(path)?.[0];
    if (!directory) {
      if (mapped || checkOnly.match(path)) continue;
      if (path.startsWith("scripts/cmds/")) continue;
      return { full: `Repository input changed: ${path}` };
    }
    const name = byDirectory.get(directory);
    if (!name) return { full: `Unmapped path in ${directory}` };
    const relative = path.slice(directory.length + 1);
    if (workspaceDocs.match(relative) || matches(ignoredInputs[name] ?? [], relative)) continue;
    if (!mapped && name === "@kipivo/e2e" && /^(?:fixtures|specs)\//.test(relative)) {
      // A new helper or suite should receive coverage before it has its own rule.
      for (const job of e2eJobs) pathJobs.add(job);
    }
    const files = changes.get(name) ?? [];
    files.push(relative);
    changes.set(name, files);
  }

  function workspaceAffected(target: string) {
    // Only the API consumes the server entry points of these packages.
    const server = target === "api";
    const pending = new Set([target]);
    for (const name of pending) {
      const workspace = byName.get(name);
      if (!workspace) continue;
      const browser = server ? undefined : browserInputs[name];
      const files = changes.get(name) ?? [];
      if (files.some((file) => !browser || matches(browser.paths, file))) return true;
      for (const dependency of browser?.dependencies ?? workspace.dependencies) {
        if (byName.has(dependency)) pending.add(dependency);
      }
    }
    return false;
  }

  const affected = new Set([...jobWorkspaces].filter(workspaceAffected));
  const jobs = Object.entries(ciInputs).flatMap(([job, rule]) => {
    const key = job as keyof typeof ciInputs;
    return pathJobs.has(key) || rule.workspaces.some((name) => affected.has(name)) ? [key] : [];
  });
  return { jobs };
}
