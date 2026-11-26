import { lookup as defaultLookup } from "node:dns/promises";
import { isIP } from "node:net";

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

export type DnsLookup = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export interface SafeFetchOptions extends Omit<RequestInit, "redirect"> {
  allowHttp?: boolean;
  maxRedirects?: number;
  timeoutMs?: number;
  lookup?: DnsLookup;
  fetchImpl?: typeof fetch;
}

const defaultMaxRedirects = 5;
const defaultTimeoutMs = 10_000;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

function parseIpv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const value = Number(part);
    if (value < 0 || value > 255) return null;
    octets.push(value);
  }
  return octets as [number, number, number, number];
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip =
    rawIp
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .split("%")[0] ?? "";
  const version = isIP(ip);
  if (version === 4) {
    const octets = parseIpv4(ip);
    if (!octets) return true;
    const [a, b, c] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (version === 6) {
    if (ip === "::" || ip === "::1") return true;
    if (ip.startsWith("::ffff:")) {
      const mapped = ip.slice("::ffff:".length);
      if (isIP(mapped) === 4) return isPrivateOrReservedIp(mapped);
      const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped);
      if (hexMatch) {
        const hi = Number.parseInt(hexMatch[1]!, 16);
        const lo = Number.parseInt(hexMatch[2]!, 16);
        const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIp(v4);
      }
      return true;
    }
    const firstHextet = Number.parseInt(ip.split(":")[0] || "0", 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    return false;
  }

  return true;
}

export async function assertSafeOutboundUrl(
  rawUrl: string | URL,
  {
    allowHttp = false,
    lookup = (host) => defaultLookup(host, { all: true }),
  }: Pick<SafeFetchOptions, "allowHttp" | "lookup"> = {},
): Promise<URL> {
  let url: URL;
  try {
    url = rawUrl instanceof URL ? new URL(rawUrl.href) : new URL(rawUrl);
  } catch {
    throw new SsrfBlockedError("Invalid outbound URL.");
  }

  const allowedProtocols = allowHttp ? ["https:", "http:"] : ["https:"];
  if (!allowedProtocols.includes(url.protocol)) {
    throw new SsrfBlockedError(`Disallowed protocol: ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new SsrfBlockedError("Outbound URLs must not embed credentials.");
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local")
  ) {
    throw new SsrfBlockedError(`Blocked local hostname: ${hostname}`);
  }

  if (isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new SsrfBlockedError(`Blocked private or reserved IP: ${hostname}`);
    }
    return url;
  }

  const records = await lookup(hostname);
  if (!records.length) {
    throw new SsrfBlockedError(`Hostname did not resolve: ${hostname}`);
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new SsrfBlockedError(`Hostname resolved to blocked IP: ${record.address}`);
    }
  }
  return url;
}

export async function ssrfSafeFetch(
  input: string | URL,
  options: SafeFetchOptions = {},
): Promise<Response> {
  const {
    allowHttp = false,
    maxRedirects = defaultMaxRedirects,
    timeoutMs = defaultTimeoutMs,
    lookup,
    fetchImpl = fetch,
    signal: userSignal,
    ...rest
  } = options;

  const signal = userSignal
    ? AbortSignal.any([userSignal, AbortSignal.timeout(timeoutMs)])
    : AbortSignal.timeout(timeoutMs);

  let currentUrl = await assertSafeOutboundUrl(input, { allowHttp, lookup });
  let method = rest.method ?? "GET";
  let body = rest.body;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchImpl(currentUrl, {
      ...rest,
      method,
      body,
      redirect: "manual",
      signal,
    });

    if (!redirectStatuses.has(response.status)) {
      return response;
    }

    const location = response.headers.get("location");
    if (!location) return response;
    if (hop === maxRedirects) {
      throw new SsrfBlockedError(`Exceeded maximum redirects (${maxRedirects}).`);
    }

    await response.body?.cancel().catch(() => {});
    currentUrl = await assertSafeOutboundUrl(new URL(location, currentUrl), { allowHttp, lookup });
    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) && method === "POST")
    ) {
      method = "GET";
      body = undefined;
    }
  }

  throw new SsrfBlockedError("Exceeded maximum redirects.");
}
