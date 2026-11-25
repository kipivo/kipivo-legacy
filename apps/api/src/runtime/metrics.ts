const boardScopes = ["personal", "team"] as const;
const fallbackReasons = [
  "redis_unconfigured",
  "redis_subscribe_failed",
  "redis_publish_failed",
  "watch_capacity",
] as const;
const jobOutcomes = {
  mail: ["succeeded", "retry", "failed", "expired", "poll_failed"],
  file_delete: ["succeeded", "retry", "poll_failed"],
  auth_cleanup: ["succeeded", "failed"],
} as const;

export type BoardScope = (typeof boardScopes)[number];
type BoardFallback = (typeof fallbackReasons)[number];
type Job = keyof typeof jobOutcomes;
type JobOutcome = (typeof jobOutcomes)[Job][number];

const buckets = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
const queueReadTimeoutMs = 1_000;

type Histogram = { count: number; sum: number; buckets: number[] };
type Queue = { read: () => Promise<number>; pending?: Promise<number | null> | undefined };

function emptyHistogram(): Histogram {
  return { count: 0, sum: 0, buckets: buckets.map(() => 0) };
}

function readQueue(queue: Queue) {
  if (queue.pending) return queue.pending;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), queueReadTimeoutMs);
  });
  const read = Promise.resolve()
    .then(queue.read)
    .then(
      (age) => (Number.isFinite(age) && age >= 0 ? age : null),
      () => null,
    );
  queue.pending = Promise.race([read, deadline]);
  // Keep sharing the timed-out sample until the underlying query settles.
  void read.then(() => {
    clearTimeout(timer);
    queue.pending = undefined;
  });
  return queue.pending;
}

export function createMetrics() {
  const watching: Record<BoardScope, number> = { personal: 0, team: 0 };
  const fallback: Record<BoardScope, Map<BoardFallback, number>> = {
    personal: new Map(),
    team: new Map(),
  };
  const confirmation = { personal: emptyHistogram(), team: emptyHistogram() };
  const outcomes = new Map<Job, Map<JobOutcome, number>>();
  const queues = new Map<Job, Queue>();

  function startBoardWatch(scope: BoardScope) {
    watching[scope]++;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      watching[scope]--;
    };
  }

  function recordBoardFallback(scope: BoardScope, reason: BoardFallback) {
    const counts = fallback[scope];
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }

  function recordBoardConfirmation(scope: BoardScope, seconds: number) {
    const histogram = confirmation[scope];
    histogram.count++;
    histogram.sum += seconds;
    buckets.forEach((bound, index) => {
      if (seconds <= bound) histogram.buckets[index]!++;
    });
  }

  function recordJobs<Worker extends Job>(
    job: Worker,
    outcome: (typeof jobOutcomes)[Worker][number],
    count = 1,
  ) {
    if (!Number.isSafeInteger(count) || count <= 0) return;
    const counts = outcomes.get(job) ?? new Map<JobOutcome, number>();
    counts.set(outcome, (counts.get(outcome) ?? 0) + count);
    outcomes.set(job, counts);
  }

  function registerQueue(job: Job, readOldestSeconds: () => Promise<number>) {
    queues.set(job, { read: readOldestSeconds });
  }

  async function render() {
    const samples = await Promise.all(
      Array.from(queues, async ([job, queue]) => ({ job, age: await readQueue(queue) })),
    );
    const lines: string[] = [];

    function family(name: string, kind: "gauge" | "counter" | "histogram", help: string) {
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${kind}`);
      return name;
    }

    const watchName = family(
      "kipivo_board_watch_requests",
      "gauge",
      "Board watch requests in flight on this API replica.",
    );
    for (const scope of boardScopes)
      lines.push(`${watchName}{scope="${scope}"} ${watching[scope]}`);

    const fallbackName = family(
      "kipivo_board_notifications_degraded_total",
      "counter",
      "Board notification fallbacks and publish failures on this API replica.",
    );
    for (const scope of boardScopes) {
      for (const reason of fallbackReasons) {
        lines.push(
          `${fallbackName}{scope="${scope}",reason="${reason}"} ${fallback[scope].get(reason) ?? 0}`,
        );
      }
    }

    const confirmationName = family(
      "kipivo_board_notification_confirmation_seconds",
      "histogram",
      "Time from receiving a Redis board signal to confirming a new revision on this API replica.",
    );
    for (const scope of boardScopes) {
      const histogram = confirmation[scope];
      const labels = `scope="${scope}"`;
      buckets.forEach((bound, index) =>
        lines.push(
          `${confirmationName}_bucket{${labels},le="${bound}"} ${histogram.buckets[index]}`,
        ),
      );
      lines.push(`${confirmationName}_bucket{${labels},le="+Inf"} ${histogram.count}`);
      lines.push(`${confirmationName}_sum{${labels}} ${histogram.sum}`);
      lines.push(`${confirmationName}_count{${labels}} ${histogram.count}`);
    }

    const outcomesName = family(
      "kipivo_background_job_results_total",
      "counter",
      "Background job outcomes and failed worker polls recorded by this API replica.",
    );
    for (const job of Object.keys(jobOutcomes) as Job[]) {
      const counts = outcomes.get(job);
      for (const outcome of jobOutcomes[job])
        lines.push(
          `${outcomesName}{worker="${job}",outcome="${outcome}"} ${counts?.get(outcome) ?? 0}`,
        );
    }

    const oldestName = family(
      "kipivo_background_queue_oldest_seconds",
      "gauge",
      "Age of the oldest pending job in the shared database queue, or zero if empty.",
    );
    for (const { job, age } of samples) {
      if (age !== null) lines.push(`${oldestName}{worker="${job}"} ${age}`);
    }

    const readName = family(
      "kipivo_background_queue_read_success",
      "gauge",
      "Whether the shared database queue was read successfully for this scrape.",
    );
    for (const { job, age } of samples)
      lines.push(`${readName}{worker="${job}"} ${age === null ? 0 : 1}`);

    return lines.join("\n") + "\n";
  }

  return {
    startBoardWatch,
    recordBoardFallback,
    recordBoardConfirmation,
    recordJobs,
    registerQueue,
    render,
  };
}

export type ApiMetrics = ReturnType<typeof createMetrics>;
