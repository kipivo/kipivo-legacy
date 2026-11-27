import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { changedPaths, workingTreeBase } from "../internal/git-changes";
import { ROOT } from "../internal/root";
import { tasks as smokeTasks } from "../turbo.json";

export const ciTasks = {
  ui: "storybook#ci:ui",
  cli: "kipivo#ci:cli",
  mobile: "mobile#build",
  desktop: "desktop#ci:desktop",
  "auth-api": "@kipivo/e2e#ci:auth-api",
  auth: "@kipivo/e2e#ci:auth",
  "auth-ui": "@kipivo/e2e#ci:auth-ui",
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
};

const CI_JOBS = Object.keys(ciTasks) as CiJob[];
const IMAGE_JOBS = Object.keys(imageDefinitions) as ImageJob[];
export const jobs = [...CI_JOBS, ...IMAGE_JOBS];
const TOPOLOGY_TASK = "kpdev#ci:topology";
const imageTaskId = (job: ImageJob) => `kpdev#ci:image:${imageDefinitions[job].app}` as const;
const smokeTaskIds = new Set<string>([...IMAGE_JOBS.map(imageTaskId), TOPOLOGY_TASK]);
const ALL_TASKS = [...Object.values(ciTasks), ...smokeTaskIds];

// Root paths already tracked by Turbo tasks in scripts/turbo.json or workspace configs.
const declaredTurboInputs = [
  ...Object.values(smokeTasks).flatMap((task) => task.inputs),
  "Cargo.toml",
  "Cargo.lock",
  "crates/**", // Shared Cargo inputs in the CLI and desktop workspace configs
  "scripts/release/copy-cli.ts",
].map((input) => new Bun.Glob(input.replace(/^\$TURBO_ROOT\$\//, "")));
const knownRootInputs = new Set([
  "assets/logo.svg",
  "scripts/kpdev.test.ts",
  "scripts/smoke/changed.ts",
  "scripts/smoke/cli.ts",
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

export function fullPlan(reason: string) {
  return makePlan(Object.fromEntries([...jobs, "topology"].map((job) => [job, [reason]])));
}

function run(command: string, args: string[], env = process.env) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024, env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

function fullRunReason(paths: string[]) {
  for (const path of paths) {
    if (
      /^README\.md$/i.test(path) ||
      /^docs\/.*\.md$/i.test(path) ||
      path.startsWith("scripts/cmds/") ||
      knownRootInputs.has(path) ||
      declaredTurboInputs.some((glob) => glob.match(path))
    )
      continue;
    const workspace = /^(?:apps|packages|tests)\/[^/]+(?=\/)/.exec(path)?.[0];
    if (!workspace) return `Repository input changed: ${path}`;
    if (!existsSync(`${workspace}/package.json`)) return `Unmapped path in ${workspace}`;
  }
}

function affectedTasks(base: string, head: string) {
  const summary = JSON.parse(
    run(process.execPath, [TURBO_BIN, "run", ...ALL_TASKS, "--affected", "--dry=json"], {
      ...process.env,
      TURBO_SCM_BASE: base,
      TURBO_SCM_HEAD: head,
    }),
  ) as { tasks: { command: string; taskId: string }[] };
  return new Set(
    summary.tasks
      .filter(({ command, taskId }) => command !== "<NONEXISTENT>" || smokeTaskIds.has(taskId))
      .map(({ taskId }) => taskId),
  );
}

function selectPlan(base: string, head?: string) {
  const paths = changedPaths(process.cwd(), base, head);
  if (!paths.length) return makePlan({}, base);
  const full = fullRunReason(paths);
  if (full) return fullPlan(full);

  const selected = affectedTasks(base, head ?? "HEAD");
  const reasons: Reasons = {};
  for (const job of CI_JOBS) {
    if (selected.has(ciTasks[job])) reasons[job] = [ciTasks[job]];
  }
  for (const job of IMAGE_JOBS) {
    const task = imageTaskId(job);
    if (selected.has(task)) reasons[job] = [task];
  }
  if (selected.has(TOPOLOGY_TASK)) reasons.topology = [TOPOLOGY_TASK];
  return makePlan(reasons, base);
}

export function planFromArgs(args: string[]) {
  if (args.length === 1 && args[0] === "--full") return fullPlan("Full run requested");
  if (args.length !== 4 || args[0] !== "--base" || args[2] !== "--head") {
    throw new Error("Usage: bun scripts/ci/plan.ts --base <ref> --head <ref> | --full");
  }
  try {
    const head = run("git", [
      "rev-parse",
      "--verify",
      "--end-of-options",
      `${args[3]}^{commit}`,
    ]).trim();
    const base = run("git", ["merge-base", "--", args[1], head]).trim();
    return selectPlan(base, head);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return fullPlan(`Cannot reliably select jobs: ${message.replace(/\s+/g, " ").slice(0, 500)}`);
  }
}

export function planWorkingTree(ref?: string) {
  const base = workingTreeBase(process.cwd(), ref);
  return { ...selectPlan(base), base };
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
    const base = plan.base ? `Base commit \`${plan.base}\`.\n\n` : "";
    const rows = (["check", ...jobs, "topology"] as const).map((job) => {
      const reasons = plan.reasons[job];
      const reason = reasons?.length ? reasons.join("; ") : "No affected consumer";
      return `| ${job} | ${plan[job] ? "yes" : "no"} | ${reason.replaceAll("|", "\\|").replaceAll("\n", " ")} |`;
    });
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## CI plan\n\n${base}| Task | Selected | Reason |\n| --- | --- | --- |\n${rows.join("\n")}\n`,
    );
  }
}

if (import.meta.main) writePlan(planFromArgs(process.argv.slice(2)));
