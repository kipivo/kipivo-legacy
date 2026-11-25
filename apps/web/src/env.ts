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
