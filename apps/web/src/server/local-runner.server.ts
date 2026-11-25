import "@tanstack/react-start/server-only";
import { openRunnerStream, requestRunner } from "@kipivo/runtime/local/connection";
import {
  runId,
  runnerInstanceHeader,
  runnerLogSequenceHeader,
  submitCheck,
} from "@kipivo/runtime/runs";
import { isLocalRunnerHost } from "@/features/runs/is-local-host";

const noStore = { "Cache-Control": "no-store" };
const error = (message: string, status: number) =>
  Response.json({ error: message }, { status, headers: noStore });

function rejectRequest(request: Request) {
  if (!import.meta.env.DEV) return error("not found", 404);
  const url = new URL(request.url);
  if (!isLocalRunnerHost(url.hostname)) {
    return error("not found", 404);
  }
  const origin = request.headers.get("origin");
  if ((origin && origin !== url.origin) || (request.method === "POST" && origin !== url.origin)) {
    return error("same-origin request required", 403);
  }
}

function upstreamHeaders(response: Response, stream = false) {
  const headers = new Headers({
    ...noStore,
    "Content-Type": stream ? "text/event-stream; charset=utf-8" : "application/json",
  });
  if (stream) headers.set("X-Accel-Buffering", "no");
  const instance = runId.safeParse(response.headers.get(runnerInstanceHeader));
  if (instance.success) headers.set(runnerInstanceHeader, instance.data);
  const seq = response.headers.get(runnerLogSequenceHeader);
  if (seq && /^\d+$/.test(seq)) headers.set(runnerLogSequenceHeader, seq);
  return headers;
}

export async function proxyRunEvents(request: Request) {
  const rejected = rejectRequest(request);
  if (rejected) return rejected;
  try {
    const response = await openRunnerStream(request.signal);
    if (response.status === 401) return error("local runner unavailable", 503);
    const stream =
      response.ok && response.headers.get("Content-Type")?.split(";", 1)[0] === "text/event-stream";
    if (response.ok && !stream) {
      await response.body?.cancel();
      return error("invalid runner event stream", 502);
    }
    return new Response(response.body, {
      status: response.status,
      headers: upstreamHeaders(response, stream),
    });
  } catch {
    return error("Local runner unavailable. Start it with kipivo serve.", 503);
  }
}

export async function proxyRuns(request: Request, id?: string) {
  const rejected = rejectRequest(request);
  if (rejected) return rejected;
  const init: RequestInit = { method: request.method, signal: request.signal };
  if (request.method === "POST") {
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      return error("invalid check", 400);
    }
    const body = submitCheck.safeParse(await request.json().catch(() => null));
    if (!body.success) return error("invalid check", 400);
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body.data);
  }
  if (id !== undefined && !runId.safeParse(id).success) return error("not found", 404);
  try {
    const response = await requestRunner(id === undefined ? "/v1/runs" : `/v1/runs/${id}`, init);
    if (response.status === 401) return error("local runner unavailable", 503);
    return new Response(response.body, {
      status: response.status,
      headers: upstreamHeaders(response),
    });
  } catch {
    return error("Local runner unavailable. Start it with kipivo serve.", 503);
  }
}
