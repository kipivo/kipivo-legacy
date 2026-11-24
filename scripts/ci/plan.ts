import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../internal/root";
import { tasks as smokeTasks } from "../turbo.json";

export const ciTasks = {
  ui: "storybook#ci:ui",
  cli: "kipivo#ci:cli",
  mobile: "mobile#build",
  desktop: "desktop#ci:desktop",
  auth: "@kipivo/e2e#ci:auth",
  e2e: "@kipivo/e2e#ci:integration",
  "web-e2e": "@kipivo/e2e#ci:web-e2e",
  "web-ui": "@kipivo/e2e#ci:web-ui",
} as const;
export const imageDefinitions = {
  "web-image": { app: "web", dockerfile: "apps/web/Dockerfile" },
  "api-image": { app: "api", dockerfile: "apps/api/Dockerfile" },
  "gateway-image": { app: "gateway", dockerfile: ".railway/gateway/Dockerfile" },
  "docs-image": { app: "docs", dockerfile: "apps/docs/Dockerfile" },
} as const;

type CiJob = keyof typeof ciTasks;
type ImageJob = keyof typeof imageDefinitions;
type Job = CiJob | ImageJob;
type ReasonJob = Job | "check" | "topology";
type Reasons = Partial<Record<ReasonJob, string[]>>;
type Plan = Record<Job, boolean> & {
  base: string;
  check: boolean;
  topology: boolean;
  images: (typeof imageDefinitions)[ImageJob][];
  reasons: Reasons;
  baseline?: string;
};
type RunAffected = (tasks: string[]) => Set<string>;
type PlanOptions = { useRailwayBuilds?: boolean; includeTopology?: boolean };

const CI_JOBS = Object.keys(ciTasks) as CiJob[];
const IMAGE_JOBS = Object.keys(imageDefinitions) as ImageJob[];
export const jobs = [...CI_JOBS, ...IMAGE_JOBS];
const imageTask = (job: ImageJob) => `ci:image:${imageDefinitions[job].app}` as const;
const imageTaskId = (job: ImageJob) => `kpdev#${imageTask(job)}`;
const imageTaskIds = new Set(IMAGE_JOBS.map(imageTaskId));
const imageBuildTask = (job: ImageJob) =>
  smokeTasks[imageTask(job)].dependsOn.find((task) => task.endsWith("#build"));
const smokeTaskConfig = "scripts/turbo.json";

function matchInputs(task: keyof typeof smokeTasks) {
  const globs = smokeTasks[task].inputs.map(
    (input) => new Bun.Glob(input.replace(/^\$TURBO_ROOT\$\//, "")),
  );
  return (path: string) => globs.some((glob) => glob.match(path));
}

// Actions policy and summaries use the paths declared in the same Turbo tasks.
const matchesSharedSmoke = matchInputs("ci:smoke:shared");
const matchesSharedImage = matchInputs("ci:image:shared");
const matchesApiImageTests = matchInputs("ci:image:api-tests");
const matchesImage = new Map(IMAGE_JOBS.map((job) => [job, matchInputs(imageTask(job))]));
const knownRootInputs = new Set([
  "assets/logo.svg",
  "scripts/kpdev.test.ts",
  "scripts/smoke/cli.sh",
  "scripts/smoke/turbo.ts",
  "scripts/check/workspace-lint.ts",
  "scripts/check/workspace-lint.test.ts",
]);
const TURBO_BIN = join(ROOT, "node_modules", ".bin", "turbo");

export function imageMatrix(plan: Record<ImageJob, boolean>) {
  return IMAGE_JOBS.filter((job) => plan[job]).map((job) => imageDefinitions[job]);
}

function makePlan(reasons: Reasons, base = ""): Plan {
  const selection = Object.fromEntries(
    jobs.map((job) => [job, Boolean(reasons[job]?.length)]),
  ) as Record<Job, boolean>;
  return {
    base,
    check: true,
    topology: Boolean(reasons.topology?.length),
    ...selection,
    images: imageMatrix(selection),
    reasons: { check: ["Every change runs the repository checks"], ...reasons },
  };
}

export function fullPlan(reason: string, includeImages = true, topology = includeImages) {
  const required: ReasonJob[] = includeImages ? [...jobs] : [...CI_JOBS];
  if (topology) required.push("topology");
  return makePlan(Object.fromEntries(required.map((job) => [job, [reason]])));
}

function run(command: string, args: string[], options: Pick<SpawnSyncOptions, "cwd" | "env"> = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

function changedPaths(base: string, head: string | undefined) {
  const tracked = run("git", [
    "diff",
    "--name-only",
    "--no-renames",
    "--no-relative",
    "-z",
    base,
    ...(head ? [head] : []),
    "--",
  ])
    .split("\0")
    .filter(Boolean);
  if (head) return tracked;
  const untracked = run("git", ["ls-files", "--others", "--exclude-standard", "-z"]);
  return [...new Set([...tracked, ...untracked.split("\0").filter(Boolean)])];
}

function isSharedImageInput(path: string) {
  return matchesSharedSmoke(path) || matchesSharedImage(path);
}

function isHostedImageInput(path: string) {
  return isSharedImageInput(path) || IMAGE_JOBS.some((job) => matchesImage.get(job)?.(path));
}

function isRootDocumentation(path: string) {
  return /^README\.md$/i.test(path) || /^docs\/.*\.md$/i.test(path);
}

function isTopologyInput(path: string) {
  return (
    path.startsWith(".railway/topology/") ||
    matchesSharedSmoke(path) ||
    path === "scripts/smoke/compose.ts" ||
    path === ".github/workflows/topology-smoke.yml"
  );
}

function isRustWorkspaceInput(path: string) {
  return path === "Cargo.toml" || path === "Cargo.lock" || path.startsWith("crates/");
}

function fullRunReason(paths: string[], head: string | undefined) {
  const workspaces = new Set<string>();
  for (const path of paths) {
    if (isRootDocumentation(path) || isTopologyInput(path)) continue;
    if (
      path.startsWith("scripts/cmds/") ||
      knownRootInputs.has(path) ||
      isRustWorkspaceInput(path) ||
      isHostedImageInput(path)
    )
      continue;
    const workspace = /^(?:apps|packages|tests)\/[^/]+(?=\/)/.exec(path)?.[0];
    if (!workspace) return `Repository input changed: ${path}`;
    workspaces.add(`${workspace}/package.json`);
  }
  if (!workspaces.size) return;
  if (!head) {
    const missing = [...workspaces].find((path) => !existsSync(path));
    return missing && `Unmapped path in ${missing.replace(/\/package\.json$/, "")}`;
  }
  const manifests = new Set(
    run("git", ["ls-tree", "-r", "--name-only", head, "--", ...workspaces])
      .trim()
      .split("\n"),
  );
  const missing = [...workspaces].find((path) => !manifests.has(path));
  if (missing) return `Unmapped path in ${missing.replace(/\/package\.json$/, "")}`;
}

function commitRef(ref: string) {
  return run("git", ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]).trim();
}

function turboVersion(directory: string) {
  const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as {
    devDependencies?: { turbo?: unknown };
  };
  const version = manifest.devDependencies?.turbo;
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) {
    throw new Error("Expected an exact Turbo version in package.json");
  }
  return version;
}

function withCheckout(
  head: string,
  visit: (directory: string, turbo: string, version: string) => void,
) {
  const root = run("git", ["rev-parse", "--show-toplevel"]).trim();
  const current = run("git", ["rev-parse", "HEAD"]).trim();
  if (
    head === current &&
    !run("git", ["status", "--porcelain", "--untracked-files=normal"], { cwd: root })
  ) {
    return visit(root, TURBO_BIN, turboVersion(root));
  }

  const temp = mkdtempSync(join(tmpdir(), "kipivo-ci-plan-"));
  try {
    const checkout = join(temp, "checkout");
    run("git", ["clone", "--quiet", "--shared", "--no-checkout", "--", root, checkout]);
    run("git", ["-c", "core.hooksPath=/dev/null", "checkout", "--quiet", "--detach", head], {
      cwd: checkout,
    });
    const version = turboVersion(checkout);
    let turbo = TURBO_BIN;
    if (
      spawnSync(process.execPath, [TURBO_BIN, "--version"], {
        cwd: temp,
        encoding: "utf8",
      }).stdout?.trim() !== version
    ) {
      const install = join(temp, "turbo");
      mkdirSync(install);
      writeFileSync(join(install, "package.json"), "{}");
      run(process.execPath, ["install", "--cwd", install, "--no-save", `turbo@${version}`]);
      turbo = join(install, "node_modules", ".bin", "turbo");
    }
    return visit(checkout, turbo, version);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

function affectedTasks(
  directory: string,
  turbo: string,
  version: string,
  base: string,
  head: string,
  tasks: string[],
) {
  const summary = JSON.parse(
    run(process.execPath, [turbo, "run", ...tasks, "--affected", "--dry=json"], {
      cwd: directory,
      env: { ...process.env, TURBO_SCM_BASE: base, TURBO_SCM_HEAD: head },
    }),
  ) as { turboVersion: string; tasks: { command: string; taskId: string }[] };
  if (summary.turboVersion !== version) throw new Error("Expected the pinned Turbo version");
  return new Set(
    summary.tasks
      .filter(({ command, taskId }) => command !== "<NONEXISTENT>" || imageTaskIds.has(taskId))
      .map(({ taskId }) => taskId),
  );
}

function selectPlan(
  base: string,
  head: string | undefined,
  { useRailwayBuilds = false, includeTopology = true }: PlanOptions,
  inspectTasks: (inspect: (runAffected: RunAffected) => void) => void,
) {
  const paths = changedPaths(base, head);
  const topologyInputs = includeTopology ? paths.filter(isTopologyInput) : [];
  const hostedImageInput = paths.some(isHostedImageInput);
  const includeImages =
    !useRailwayBuilds ||
    hostedImageInput ||
    paths.some((path) => !isTopologyInput(path) && path.startsWith(".railway/"));
  const full = fullRunReason(paths, head);
  if (full) {
    return fullPlan(
      full,
      includeImages,
      includeTopology && (includeImages || topologyInputs.length > 0),
    );
  }

  const reasons: Reasons = { topology: topologyInputs };
  const inspectCi = paths.some(
    (path) =>
      path === imageDefinitions["api-image"].dockerfile ||
      matchesSharedSmoke(path) ||
      (!isRootDocumentation(path) && !isTopologyInput(path) && !isHostedImageInput(path)),
  );
  const directImageInputs = new Map(
    IMAGE_JOBS.map((job) => [
      job,
      paths.filter(
        (path) =>
          isSharedImageInput(path) ||
          matchesImage.get(job)?.(path) ||
          (job === "api-image" && matchesApiImageTests(path)),
      ),
    ]),
  );
  // Image-only changes keep their explicit scope even if Turbo sees a root dependency change.
  const imageJobs = includeImages
    ? IMAGE_JOBS.filter(
        (job) => directImageInputs.get(job)?.length || (inspectCi && imageBuildTask(job)),
      )
    : [];
  // Replaying older commits still uses the build tasks present at that revision.
  const hasImageTasks =
    imageJobs.length > 0 &&
    (head
      ? Boolean(run("git", ["ls-tree", "--name-only", head, "--", smokeTaskConfig]).trim())
      : existsSync(smokeTaskConfig));
  const tasks = [
    ...(inspectCi ? Object.values(ciTasks) : []),
    ...(hasImageTasks ? imageJobs.map(imageTaskId) : []),
  ];
  if (tasks.length) {
    inspectTasks((runAffected) => {
      const selected = runAffected(tasks);
      for (const job of CI_JOBS) {
        const task = ciTasks[job];
        if (inspectCi && selected.has(task)) reasons[job] = [task];
      }
      if (hasImageTasks) {
        for (const job of imageJobs) {
          const task = imageTaskId(job);
          if (selected.has(task)) reasons[job] = [task];
        }
      } else if (imageJobs.length) {
        const builds = runAffected(["build"]);
        for (const job of imageJobs) {
          const task = imageBuildTask(job);
          if (!task || !builds.has(task)) continue;
          // Web includes Docs as a prerequisite even when only Web changed.
          if (job === "docs-image" && !runAffected([task]).has(task)) continue;
          (reasons[job] ??= []).push(task);
        }
      }
    });
  }
  for (const job of imageJobs) {
    const directInputs = directImageInputs.get(job);
    if (directInputs?.length && (!hasImageTasks || reasons[job])) reasons[job] = directInputs;
  }
  if (includeTopology && useRailwayBuilds && IMAGE_JOBS.some((job) => reasons[job]?.length)) {
    topologyInputs.push("Image checks selected");
  }
  return makePlan(reasons, base);
}

export function planFromArgs(args: string[], options: PlanOptions = {}) {
  if (args.length === 1 && args[0] === "--full") {
    return fullPlan("Full run requested", true, options.includeTopology);
  }
  if (args.length !== 4 || args[0] !== "--base" || args[2] !== "--head") {
    throw new Error("Usage: kpdev ci plan --base <sha> --head <sha> | --next | --canary | --full");
  }
  try {
    const head = commitRef(args[3]);
    const base = run("git", ["merge-base", "--", args[1], head]).trim();
    return selectPlan(base, head, options, (inspect) =>
      withCheckout(head, (directory, turbo, version) =>
        inspect((tasks) => affectedTasks(directory, turbo, version, base, head, tasks)),
      ),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fullPlan(
      `Cannot reliably select jobs: ${message.replace(/\s+/g, " ").slice(0, 500)}`,
      true,
      options.includeTopology,
    );
  }
}

export function planWorkingTree(ref?: string) {
  const head = commitRef("HEAD");
  if (ref === undefined) {
    // Use refs already available locally. The planner never fetches or changes the index.
    for (const candidate of ["origin/HEAD", "@{upstream}"]) {
      try {
        ref = commitRef(candidate);
        break;
      } catch {
        // A fresh repository may have neither a remote default nor an upstream.
      }
    }
  } else {
    ref = commitRef(ref);
  }
  const base = run("git", ["merge-base", "--", ref ?? head, head]).trim();
  const directory = process.cwd();
  const plan = selectPlan(base, undefined, {}, (inspect) => {
    const version = turboVersion(directory);
    inspect((tasks) => affectedTasks(directory, TURBO_BIN, version, base, head, tasks));
  });
  return { ...plan, base };
}

const commitSha = /^[0-9a-f]{40}$/;

async function findSuccessfulPushAncestor(branch: "next" | "canary", env: NodeJS.ProcessEnv) {
  const {
    GITHUB_API_URL: api,
    GITHUB_REPOSITORY: repository,
    GITHUB_SHA: head,
    GITHUB_TOKEN: token,
  } = env;
  if (!api || !repository || !token || !head || !commitSha.test(head)) return;

  try {
    const url = new URL(`${api}/repos/${repository}/actions/workflows/ci.yml/runs`);
    url.search = new URLSearchParams({
      branch,
      event: "push",
      status: "success",
      per_page: "100",
    }).toString();
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" };
    const signal = AbortSignal.timeout(10_000);
    let hasSuccessfulPush = false;

    for (let page = 1; ; page++) {
      url.searchParams.set("page", String(page));
      const response = await fetch(url, { headers, signal });
      if (!response.ok) return;
      const { workflow_runs: runs } = (await response.json()) as {
        workflow_runs?: Array<{
          head_sha?: unknown;
          conclusion?: unknown;
          event?: unknown;
          head_branch?: unknown;
        } | null>;
      };
      if (!Array.isArray(runs)) return;

      for (const entry of runs) {
        const sha = entry?.head_sha;
        if (
          entry?.conclusion !== "success" ||
          entry.event !== "push" ||
          entry.head_branch !== branch ||
          typeof sha !== "string" ||
          !commitSha.test(sha) ||
          sha === head
        ) {
          continue;
        }
        hasSuccessfulPush = true;
        if (
          spawnSync("git", ["merge-base", "--is-ancestor", sha, head], { stdio: "ignore" })
            .status === 0
        ) {
          return { baseline: sha, head, hasSuccessfulPush };
        }
      }
      if (!response.headers.get("link")?.includes('rel="next"')) {
        return { baseline: null, head, hasSuccessfulPush };
      }
    }
  } catch {
    // CI history must be verifiable before it can narrow the plan.
  }
}

export async function planForNextPush(env = process.env) {
  const next = await findSuccessfulPushAncestor("next", env);
  if (!next?.baseline) return fullPlan("No successful next CI ancestor available");
  const { baseline, head } = next;
  const plan = planFromArgs(["--base", baseline, "--head", head], {
    useRailwayBuilds: true,
  });
  return { ...plan, baseline };
}

export async function planForCanaryPush(env = process.env) {
  const history = await findSuccessfulPushAncestor("canary", env);
  if (!history) return fullPlan("Cannot verify canary CI history", true, false);
  if (history.hasSuccessfulPush && !history.baseline) {
    return fullPlan("No successful canary CI ancestor available", true, false);
  }

  const { head } = history;
  let { baseline } = history;
  if (!baseline) {
    // A fresh validation branch must include the entire range since it diverged from next.
    try {
      baseline = run("git", ["merge-base", "--all", "--", "refs/remotes/origin/next", head]).trim();
    } catch {
      return fullPlan("Cannot find a common commit with origin/next", true, false);
    }
    if (!commitSha.test(baseline) || baseline === head) {
      return fullPlan("Cannot identify where canary diverged from origin/next", true, false);
    }
  }
  const plan = planFromArgs(["--base", baseline, "--head", head], { includeTopology: false });
  return { ...plan, baseline };
}

export function writePlan(plan: Plan) {
  console.log(JSON.stringify(plan, null, 2));
  if (process.env.GITHUB_OUTPUT) {
    const selection = Object.fromEntries(jobs.map((job) => [job, plan[job]]));
    const outputs = [
      `base=${plan.base}`,
      ...jobs.map((job) => `${job}=${plan[job]}`),
      `has-images=${plan.images.length > 0}`,
      `run-topology=${plan.topology}`,
      `images=${JSON.stringify({ include: plan.images })}`,
      `plan=${JSON.stringify({ ...selection, images: plan.images })}`,
    ];
    appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join("\n")}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const commit = plan.baseline ?? plan.base;
    const baseline = commit ? `Baseline commit \`${commit}\`.\n\n` : "";
    const rows = (["check", ...jobs, "topology"] as const).map((job) => {
      const reasons = plan.reasons[job];
      const reason = reasons?.length ? reasons.join("; ") : "No affected consumer";
      return `| ${job} | ${plan[job] ? "yes" : "no"} | ${reason.replaceAll("|", "\\|").replaceAll("\n", " ")} |`;
    });
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## CI plan\n\n${baseline}| Task | Selected | Reason |\n| --- | --- | --- |\n${rows.join("\n")}\n`,
    );
  }
}

export async function runPlan(args: string[]) {
  if (args.length === 1) {
    if (args[0] === "--next") return writePlan(await planForNextPush());
    if (args[0] === "--canary") return writePlan(await planForCanaryPush());
  }
  writePlan(planFromArgs(args));
}

if (import.meta.main) await runPlan(process.argv.slice(2));
