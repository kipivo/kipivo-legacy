import "@tanstack/react-start/server-only";
import { parseHttpOrigin, z, type Preset } from "@kipivo/env";

export const webEnv = {
  id: "web",
  server: {
    API_ORIGIN: z.string().optional(),
    WEB_TERMS_URL: z.string().optional(),
    WEB_PRIVACY_URL: z.string().optional(),
  },
} as const satisfies Preset;

export function resolveApiOrigin(apiOrigin: string | undefined, development: boolean) {
  return parseHttpOrigin(apiOrigin ?? (development ? "http://127.0.0.1:3001" : ""));
}

function parsePolicyUrl(value: string | undefined) {
  const url = value === undefined ? null : URL.parse(value.trim());
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    return null;
  }
  return url.href;
}

export function resolvePolicyLinks(env: { WEB_TERMS_URL?: string; WEB_PRIVACY_URL?: string }) {
  return {
    terms: parsePolicyUrl(env.WEB_TERMS_URL),
    privacy: parsePolicyUrl(env.WEB_PRIVACY_URL),
  };
}

export type PolicyUrls = ReturnType<typeof resolvePolicyLinks>;
