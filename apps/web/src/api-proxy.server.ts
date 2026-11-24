import "@tanstack/react-start/server-only";
import { createEnv } from "@kipivo/env";
import { resolveApiOrigin, webEnv } from "./env.server";

const requestHeaders = [
  "accept",
  "content-type",
  "cookie",
  "origin",
  "referer",
  "x-captcha-response",
  "x-forwarded-for",
  "x-real-ip",
  "x-request-id",
  "sec-fetch-site",
  "sec-fetch-mode",
  "sec-fetch-dest",
];
const responseHeaders = [
  "allow",
  "content-disposition",
  "content-length",
  "content-type",
  "location",
  "retry-after",
  "www-authenticate",
  "x-content-type-options",
  "x-request-id",
];

export function proxyProcedures(request: Request) {
  const path = new URL(request.url).pathname;
  const isFileTransfer =
    (request.method === "POST" && path === "/api/v1/files") ||
    (request.method === "GET" && /^\/api\/v1\/files\/[^/]+\/content$/.test(path));
  return proxyApi(request, {
    additionalRequestHeaders: ["authorization"],
    timeoutMs: isFileTransfer ? 120_000 : undefined,
  });
}

export async function proxyApi(
  request: Request,
  {
    unavailableMessage = "API unavailable.",
    additionalRequestHeaders,
    timeoutMs = 10_000,
  }: {
    unavailableMessage?: string;
    additionalRequestHeaders?: readonly string[];
    timeoutMs?: number;
  } = {},
) {
  const unavailable = () =>
    Response.json(
      { error: unavailableMessage },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  const env = createEnv(webEnv);
  const apiOrigin = resolveApiOrigin(env.API_ORIGIN, import.meta.env.DEV);
  const source = new URL(request.url);
  if (!apiOrigin || apiOrigin === source.origin) return unavailable();

  const destination = new URL(apiOrigin);
  destination.pathname = source.pathname;
  destination.search = source.search;
  const headers = new Headers();
  const allowedHeaders = additionalRequestHeaders
    ? [...requestHeaders, ...additionalRequestHeaders]
    : requestHeaders;
  for (const name of allowedHeaders) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const init: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers,
    redirect: "manual",
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]),
  };
  if (request.body) {
    init.body = request.body;
    init.duplex = "half";
  }

  try {
    const upstream = await fetch(destination, init);
    const result = new Headers({ "Cache-Control": "no-store" });
    for (const name of responseHeaders) {
      const value = upstream.headers.get(name);
      if (value !== null) result.set(name, value);
    }
    for (const cookie of upstream.headers.getSetCookie()) result.append("Set-Cookie", cookie);
    return new Response(upstream.body, { status: upstream.status, headers: result });
  } catch {
    return unavailable();
  }
}
