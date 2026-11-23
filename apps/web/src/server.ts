import "@tanstack/react-start/server-only";
import { randomBytes } from "node:crypto";
import type { Register } from "@tanstack/react-router";
import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";
import { createEnv } from "@kipivo/env";
import { config as configureZod } from "zod";
import { resolvePolicyLinks, webEnv } from "./env.server";

configureZod({ jitless: true });

const policyLinks = resolvePolicyLinks(createEnv(webEnv));

const handle = createStartHandler((context) => {
  const { router, responseHeaders } = context;
  const nonce = router.options.ssr?.nonce;
  if (nonce) {
    responseHeaders.set(
      import.meta.env.PROD ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only",
      [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-src https://challenges.cloudflare.com",
        "frame-ancestors 'none'",
        "form-action 'self'",
        `script-src 'self' 'nonce-${nonce}' https://static.cloudflareinsights.com/beacon.min.js https://cloud.umami.is/script.js https://challenges.cloudflare.com`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "connect-src 'self' https://cloudflareinsights.com https://gateway.umami.is",
      ].join("; "),
    );
    responseHeaders.set("Cache-Control", "no-store");
  }
  return defaultStreamHandler(context);
});

export default createServerEntry<Register>({
  fetch(request, options) {
    return handle(request, {
      ...options,
      context: { ...options?.context, nonce: randomBytes(16).toString("base64"), policyLinks },
    });
  },
});
