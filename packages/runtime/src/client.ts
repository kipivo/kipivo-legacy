import { readEventStream } from "./event-stream";
import {
  runDetail,
  runId,
  runList,
  runnerError,
  runnerInstanceHeader,
  runnerLogSequenceHeader,
  runnerStreamEvent,
  submittedRun,
  type RunnerStreamEvent,
} from "./runs";

export class RunnerRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class RunnerChanged extends Error {}

type RequestRuns = (suffix: "" | `/${string}`, init: RequestInit) => Promise<Response>;

async function readResponse(response: Response, expectedInstance?: string | null) {
  const instance = response.headers.get(runnerInstanceHeader);
  // A missing run is meaningful only when the list and detail came from the same runner.
  if (
    expectedInstance !== undefined &&
    (response.ok || response.status === 404) &&
    instance !== expectedInstance
  ) {
    throw new RunnerChanged("The local runner changed.");
  }
  if (!response.ok) {
    const error = runnerError.safeParse(await response.json().catch(() => null));
    throw new RunnerRequestError(
      response.status,
      error.success ? error.data.error : "Could not reach the local runner.",
    );
  }
  return { data: (await response.json()) as unknown, instance };
}

export function createRunnerClient(request: RequestRuns) {
  async function getRunSnapshot(
    id: string,
    options: { signal?: AbortSignal; expectedInstance?: string | null } = {},
  ) {
    const response = await request(`/${runId.parse(id)}`, { signal: options.signal });
    const { data } = await readResponse(response, options.expectedInstance);
    const detail = runDetail.parse(data);
    if (detail.id !== id) throw new Error("The local runner returned a different run.");
    const header = response.headers.get(runnerLogSequenceHeader);
    const seq = header === null ? undefined : Number(header);
    if (seq !== undefined && (!/^\d+$/.test(header!) || !Number.isSafeInteger(seq))) {
      throw new Error("The local runner returned an invalid log sequence.");
    }
    return { detail, seq };
  }
  return {
    async listRuns(signal?: AbortSignal) {
      const { data, instance } = await readResponse(await request("", { signal }));
      return { runs: runList.parse(data), instance };
    },
    getRunSnapshot,
    async getRun(id: string, options?: Parameters<typeof getRunSnapshot>[1]) {
      return (await getRunSnapshot(id, options)).detail;
    },
    async subscribeEvents(options: {
      signal?: AbortSignal;
      onOpen: (instance: string) => void;
      onEvent: (event: RunnerStreamEvent) => void;
    }) {
      const response = await request("/events", {
        signal: options.signal,
        headers: { Accept: "text/event-stream" },
      });
      if (!response.ok) await readResponse(response);
      const instance = runId.safeParse(response.headers.get(runnerInstanceHeader));
      const type = response.headers.get("content-type")?.split(";", 1)[0];
      if (!instance.success || type !== "text/event-stream" || !response.body) {
        await response.body?.cancel();
        throw new Error("The local runner returned an invalid event stream.");
      }
      let hasSnapshot = false;
      await readEventStream(response.body, options.signal, (data) => {
        const event = runnerStreamEvent.parse(JSON.parse(data));
        if (!hasSnapshot) {
          if (event.type !== "snapshot")
            throw new Error("The runner stream did not begin with a snapshot.");
          hasSnapshot = true;
          options.onOpen(instance.data);
        }
        options.onEvent(event);
      });
    },
    async submitCheck(signal?: AbortSignal) {
      const response = await request("", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "check" }),
      });
      const { data, instance } = await readResponse(response);
      return { id: submittedRun.parse(data).id, instance };
    },
  };
}
