import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { changedPaths, workingTreeBase } from "../internal/git-changes";
import { affectedJobs } from "./inputs";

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

function run(command: string, args: string[]) {
  const result = spawnSync(command, args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

function selectPlan(base: string, head?: string) {
  const cwd = process.cwd();
  const paths = changedPaths(cwd, base, head);
  if (!paths.length) return makePlan({}, base);
  const selection = affectedJobs(cwd, paths);
  if ("full" in selection) return fullPlan(selection.full);

  const reasons: Reasons = {};
  for (const job of selection.jobs) {
    if (job === "topology") reasons.topology = [TOPOLOGY_TASK];
    else if (job in ciTasks) reasons[job] = [ciTasks[job as CiJob]];
    else reasons[job] = [imageTaskId(job as ImageJob)];
  }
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
