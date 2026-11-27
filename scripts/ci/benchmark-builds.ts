import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const targets = ["docs", "web"] as const;
const stages = ["cold", "warm"] as const;
const runners = ["Turbo", "Vite+"] as const;
const tasks = ["paraglide", "docs", "web"] as const;
const headers = {
  Turbo: {
    paraglide: "@kipivo/i18n:compile: cache ",
    docs: "docs:build: cache ",
    web: "web:build: cache ",
  },
  "Vite+": { paraglide: "~/packages/i18n$ ", docs: "~/apps/docs$ ", web: "~/apps/web$ " },
};
const generatedPaths = [
  ".turbo",
  "packages/i18n/generated",
  "packages/i18n/project.inlang/cache",
  "node_modules/.vite",
  ...targets.flatMap((app) =>
    [
      ".output",
      ".source",
      ".tanstack",
      ".turbo",
      "node_modules/.vite",
      "node_modules/.nitro",
      "node_modules/.cache",
    ].map((path) => `apps/${app}/${path}`),
  ),
];
const docsArtifacts = [
  "packages/i18n/generated/runtime.js",
  "apps/docs/.output/server/index.mjs",
  "apps/docs/.output/public/zh-CN/terms/index.html",
];
const webArtifacts = ["apps/web/.output/server/index.mjs", "apps/web/.output/public/sitemap.xml"];

type Target = (typeof targets)[number];
type Sample = {
  runner: (typeof runners)[number];
  target: Target;
  round: number;
  stage: (typeof stages)[number];
  seconds: number;
  cache: Partial<Record<(typeof tasks)[number], "hit" | "executed" | "unknown">>;
};

function git(cwd: string, args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim());
  return result.stdout.trim();
}

function resetGeneratedFiles(checkout: string, resultDirectory: string) {
  for (const path of generatedPaths) {
    const generated = join(checkout, path);
    if (resultDirectory === generated || resultDirectory.startsWith(generated + sep)) {
      throw new Error(`Report directory is inside a build output at ${generated}.`);
    }
    if (!existsSync(generated)) continue;
    const parent = relative(checkout, realpathSync(dirname(generated)));
    if (parent === ".." || parent.startsWith(".." + sep)) {
      throw new Error(`Refusing to clear a cache linked outside the checkout at ${generated}.`);
    }
    rmSync(generated, { force: true, recursive: true });
  }
}

function sampleBuild(
  checkout: string,
  logs: string,
  env: NodeJS.ProcessEnv,
  request: Omit<Sample, "cache" | "seconds">,
  turboCache: string,
): Sample {
  const { runner, target, round, stage } = request;
  const logPath = join(
    logs,
    `${round}-${target}-${runner === "Turbo" ? "turbo" : "vite-plus"}-${stage}.log`,
  );
  const args = ["run", "build", `--filter=${target}`];
  if (runner === "Turbo") args.push("--cache=local:rw", `--cache-dir=${turboCache}`);
  const log = openSync(logPath, "w");
  const start = performance.now();
  const result = spawnSync(process.execPath, args, {
    cwd: checkout,
    env,
    stdio: ["ignore", log, log],
  });
  const seconds = (performance.now() - start) / 1000;
  closeSync(log);
  if (result.error)
    throw new Error(`Could not start ${runner}, see ${logPath}.`, { cause: result.error });
  if (result.status !== 0) throw new Error(`${runner} ${target} ${stage} failed, see ${logPath}.`);

  const artifacts = target === "web" ? docsArtifacts.concat(webArtifacts) : docsArtifacts;
  for (const path of artifacts) {
    if (!statSync(join(checkout, path), { throwIfNoEntry: false })?.size) {
      throw new Error(
        `Missing or empty ${path} after ${runner} ${target} ${stage}, see ${logPath}.`,
      );
    }
  }

  const lines = Bun.stripANSI(readFileSync(logPath, "utf8"))
    .split("\n")
    .map((line, index, logLines) => {
      // Turbo puts the task name and cache status on separate lines in Actions.
      const next = logLines[index + 1];
      if (runner === "Turbo" && line.startsWith("::group::") && next?.startsWith("cache ")) {
        return `${line.slice("::group::".length)}: ${next}`;
      }
      return line;
    });
  const cache: Sample["cache"] = {};
  for (const task of tasks) {
    if (task === "web" && target === "docs") continue;
    const matches = lines.filter((line) => line.startsWith(headers[runner][task]));
    if (matches.length !== 1) cache[task] = "unknown";
    else cache[task] = matches[0].includes("cache hit, replaying") ? "hit" : "executed";
  }
  return { ...request, seconds, cache };
}

function hitCount(statuses: Sample["cache"]["docs"][]) {
  const measured = statuses.filter(Boolean);
  const hits = measured.filter((status) => status === "hit").length;
  const unknown = measured.filter((status) => status === "unknown").length;
  return unknown ? `${hits}/${measured.length} (${unknown} unknown)` : `${hits}/${measured.length}`;
}

function summary(samples: Sample[], revisions: Record<Sample["runner"], string>, rounds: number) {
  const lines = [
    "## Web and Docs build benchmark",
    "",
    `Turbo \`${revisions.Turbo}\` and Vite+ \`${revisions["Vite+"]}\` run on the same ${process.platform}/${process.arch} worker with Bun ${Bun.version}.`,
    `The table reports median wall-clock seconds across ${rounds} serial rounds. Cold builds start with empty local task caches and generated outputs. Each warm build immediately repeats the same command. Dependency installation is outside the timer.`,
    "Web includes Docs and Paraglide. The application and Paraglide columns count task hits separately.",
    "",
    "| Target | Runner | Stage | Median seconds | Application hits | Paraglide hits |",
    "| --- | --- | --- | ---: | ---: | ---: |",
  ];
  for (const target of targets) {
    for (const runner of runners) {
      for (const stage of stages) {
        const group = samples.filter(
          (sample) =>
            sample.runner === runner && sample.target === target && sample.stage === stage,
        );
        if (!group.length) continue;
        const seconds = group.map((sample) => sample.seconds).sort((a, b) => a - b);
        const middle = Math.floor(seconds.length / 2);
        const median = (seconds[Math.floor((seconds.length - 1) / 2)] + seconds[middle]) / 2;
        const application = hitCount(group.flatMap(({ cache }) => [cache.docs, cache.web]));
        const paraglide = hitCount(group.map(({ cache }) => cache.paraglide));
        lines.push(
          `| ${target} | ${runner} | ${stage} | ${median.toFixed(2)} | ${application} | ${paraglide} |`,
        );
      }
    }
  }
  return lines.join("\n") + "\n";
}

const [turboPath, vitePlusPath, resultPath, roundCount = "3"] = process.argv.slice(2);
const rounds = Number(roundCount);
if (!turboPath || !vitePlusPath || !resultPath || !Number.isSafeInteger(rounds) || rounds < 1) {
  throw new Error(
    "Usage: bun scripts/ci/benchmark-builds.ts <turbo-checkout> <vite-plus-checkout> <results> [rounds]",
  );
}

const checkouts = { Turbo: realpathSync(turboPath), "Vite+": realpathSync(vitePlusPath) };
if (checkouts.Turbo === checkouts["Vite+"]) throw new Error("Use two separate checkouts.");
for (const checkout of Object.values(checkouts)) {
  if (realpathSync(git(checkout, ["rev-parse", "--show-toplevel"])) !== checkout) {
    throw new Error(`Pass the checkout root at ${checkout}.`);
  }
  if (git(checkout, ["ls-files", "--", ...generatedPaths])) {
    throw new Error(`Refusing to clear tracked files at ${checkout}.`);
  }
}
const revisions = {
  Turbo: git(checkouts.Turbo, ["rev-parse", "--short", "HEAD"]),
  "Vite+": git(checkouts["Vite+"], ["rev-parse", "--short", "HEAD"]),
};
mkdirSync(resolve(resultPath), { recursive: true });
const results = realpathSync(resultPath);
const logs = join(results, "logs");
mkdirSync(logs, { recursive: true });
const csv = join(results, "measurements.csv");
writeFileSync(csv, "runner,target,round,stage,seconds,paraglide,docs,web\n", { flag: "wx" });
const env: NodeJS.ProcessEnv = {
  ...process.env,
  BUN_INSTALL: dirname(dirname(realpathSync(process.execPath))),
  TURBO_TELEMETRY_DISABLED: "1",
  VP_ENV_FORBIDDEN: "1",
};
for (const key of [
  "NODE_ENV",
  "KIPIVO_E2E_VITE_CACHE_DIR",
  "VITE_CLOUDFLARE_ANALYTICS_TOKEN",
  "VITE_UMAMI_WEBSITE_ID",
  "VITE_STATUS_URL",
]) {
  delete env[key];
}

const samples: Sample[] = [];
try {
  for (let round = 1; round <= rounds; round++) {
    const targetOrder = round % 2 === 1 ? targets : [...targets].reverse();
    for (const target of targetOrder) {
      const order = (round + targets.indexOf(target)) % 2 === 1 ? runners : [...runners].reverse();
      for (const runner of order) {
        const checkout = checkouts[runner];
        resetGeneratedFiles(checkout, results);
        const turboCache = join(checkout, ".turbo", `benchmark-${round}-${target}`);
        if (runner === "Turbo") mkdirSync(turboCache, { recursive: true });
        for (const stage of stages) {
          const sample = sampleBuild(
            checkout,
            logs,
            env,
            { runner, target, round, stage },
            turboCache,
          );
          samples.push(sample);
          const { seconds, cache } = sample;
          appendFileSync(
            csv,
            [
              runner,
              target,
              round,
              stage,
              seconds.toFixed(3),
              cache.paraglide,
              cache.docs,
              cache.web,
            ].join(",") + "\n",
          );
          console.log(`Round ${round}: ${runner} ${target} ${stage} in ${seconds.toFixed(2)}s`);
        }
      }
    }
  }
} finally {
  const report = summary(samples, revisions, rounds);
  writeFileSync(join(results, "summary.md"), report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  console.log(report);
}
