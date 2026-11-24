import type { Context } from "hono";

export function isTrustedOrigin(trustedOrigins: readonly string[] | undefined, headers: Headers) {
  const origin = headers.get("origin");
  return origin !== null && (trustedOrigins?.includes(origin) ?? false);
}

export function forwardAuthHeaders(outgoing: Headers, target: Headers | Context) {
  const cookies = outgoing.getSetCookie();
  const retry = outgoing.get("retry-after");
  if (target instanceof Headers) {
    for (const cookie of cookies) target.append("set-cookie", cookie);
    if (retry) target.set("retry-after", retry);
    return;
  }
  for (const cookie of cookies) target.header("Set-Cookie", cookie, { append: true });
  if (retry) target.header("Retry-After", retry);
}
