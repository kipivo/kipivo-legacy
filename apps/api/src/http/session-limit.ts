import { SessionReadError } from "@kipivo/auth/session";
import { clientAddress } from "./client-address";
import { createMemoryRateLimitStore, type RateLimitStore } from "./rate-limit";

const sessionRule = { max: 100, windowSeconds: 10 } as const;

// Match Better Auth's default production allowance for a session read.
export function createSessionLimit(
  trustProxy = false,
  {
    bucket = "session",
    store = createMemoryRateLimitStore(),
  }: { bucket?: string; store?: RateLimitStore } = {},
) {
  return async (request: Request, outgoing: Headers) => {
    const address = clientAddress(request, trustProxy);
    const result = await store.consume(`${bucket}:${address || "unknown"}`, sessionRule);
    if (!result.allowed) {
      outgoing.set("Retry-After", String(result.retryAfterSeconds ?? 1));
      throw new SessionReadError(429);
    }
  };
}
