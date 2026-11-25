import { createEnv, parseHttpOrigin, z, type Preset, type RuntimeEnv } from "@kipivo/env";
import { site } from "@kipivo/shared/site";
import { createServerOnlyFn } from "@tanstack/react-start";

function optionalEnvValue(value: string | undefined) {
  return value?.trim() || undefined;
}

export const env = {
  VITE_CLOUDFLARE_ANALYTICS_TOKEN: optionalEnvValue(
    import.meta.env.VITE_CLOUDFLARE_ANALYTICS_TOKEN,
  ),
  VITE_UMAMI_WEBSITE_ID: optionalEnvValue(import.meta.env.VITE_UMAMI_WEBSITE_ID),
  VITE_STATUS_URL: import.meta.env.VITE_STATUS_URL,
};

const kipivoHostname = new URL(site.origin).hostname;
export const kipivoStatusPage = "https://status.kipivo.com/";
export const kipivoStatusFeed = new URL("index.json", kipivoStatusPage).href;
const configuredStatusUrl = env.VITE_STATUS_URL?.trim();
const statusPage =
  configuredStatusUrl && /^https?:\/\//i.test(configuredStatusUrl)
    ? parseWebUrl(configuredStatusUrl)
    : null;

export function getStatusPageUrl(origin: string) {
  return statusPage ?? (new URL(origin).hostname === kipivoHostname ? kipivoStatusPage : null);
}

const webEnv = {
  id: "web",
  server: {
    API_ORIGIN: z.string().optional(),
    WEB_TERMS_URL: z.string().optional(),
    WEB_PRIVACY_URL: z.string().optional(),
  },
} as const satisfies Preset;

function parseWebUrl(value: string | undefined) {
  const url = value === undefined ? null : URL.parse(value.trim());
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    return null;
  }
  return url.href;
}

export const getServerEnv = createServerOnlyFn(
  ({
    runtimeEnv,
    development = import.meta.env.DEV,
  }: { runtimeEnv?: RuntimeEnv; development?: boolean } = {}) => {
    const { API_ORIGIN, WEB_TERMS_URL, WEB_PRIVACY_URL } = createEnv(webEnv, { runtimeEnv });
    return {
      apiOrigin: parseHttpOrigin(API_ORIGIN ?? (development ? "http://127.0.0.1:3001" : "")),
      policyLinks: {
        terms: parseWebUrl(WEB_TERMS_URL),
        privacy: parseWebUrl(WEB_PRIVACY_URL),
      },
    };
  },
);

export type PolicyUrls = ReturnType<typeof getServerEnv>["policyLinks"];
