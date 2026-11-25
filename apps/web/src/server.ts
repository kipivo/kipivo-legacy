import "@tanstack/react-start/server-only";
import { randomBytes } from "node:crypto";
import type { Register } from "@tanstack/react-router";
import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";
import { config as configureZod } from "zod";
import { env, getServerEnv, getStatusPageUrl, kipivoStatusFeed, kipivoStatusPage } from "./env";

configureZod({ jitless: true });

const { policyLinks } = getServerEnv();

const handle = createStartHandler((context) => {
  const { request, router, responseHeaders } = context;
  const nonce = router.options.ssr?.nonce;
  if (nonce) {
    const url = new URL(request.url);
    const homepage = url.pathname === "/";
    const scripts = ["'self'", `'nonce-${nonce}'`, "https://challenges.cloudflare.com"];
    const connections = ["'self'"];
    if (homepage && getStatusPageUrl(url.origin) === kipivoStatusPage) {
      connections.push(kipivoStatusFeed);
    }
    if (homepage && env.VITE_CLOUDFLARE_ANALYTICS_TOKEN) {
      scripts.push("https://static.cloudflareinsights.com/beacon.min.js");
      connections.push("https://cloudflareinsights.com");
    }
    if (homepage && env.VITE_UMAMI_WEBSITE_ID) {
      scripts.push("https://cloud.umami.is/script.js");
      connections.push("https://gateway.umami.is");
    }
    responseHeaders.set(
      import.meta.env.PROD ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only",
      [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-src https://challenges.cloudflare.com",
        "frame-ancestors 'none'",
        "form-action 'self'",
        `script-src ${scripts.join(" ")}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        `connect-src ${connections.join(" ")}`,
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
