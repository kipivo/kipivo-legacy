import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { paraglide } from "@kipivo/i18n/vite";
import { site } from "@kipivo/shared/site";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { docsBase, docsPort } from "docs/mount";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

const docsAssets = fileURLToPath(new URL("../docs/.output/public", import.meta.url));
const docsDev = `http://127.0.0.1:${docsPort}`;

const taskConfig = {
  run: {
    tasks: {
      "workspace:dev": {
        command: "bun run dev",
        cache: false,
      },
      "workspace:build": {
        command: "bun run build",
        dependsOn: ["docs#workspace:build"],
        cache: {
          input: [
            {
              auto: true,
            },
            "!.output",
            "!.output/**",
            "!src/routeTree.gen.ts",
          ],
          output: [".output/**", "src/routeTree.gen.ts"],
          env: ["VITE_CLOUDFLARE_ANALYTICS_TOKEN", "VITE_UMAMI_WEBSITE_ID", "VITE_STATUS_URL"],
        },
      },
      "workspace:typecheck": {
        command: "bun run typecheck",
        dependsOn: ["@kipivo/i18n#compile:production"],
        cache: {
          input: [
            {
              auto: true,
            },
            "!src/routeTree.gen.ts",
          ],
          output: ["src/routeTree.gen.ts"],
        },
      },
      "workspace:test": {
        command: "bun run test",
        dependsOn: ["@kipivo/i18n#compile:production"],
      },
    },
  },
};

export default defineConfig({
  ...taskConfig,
  cacheDir: process.env.KIPIVO_E2E_VITE_CACHE_DIR,
  resolve: { tsconfigPaths: true, dedupe: ["react", "react-dom"] },
  server: {
    proxy: {
      [`^${docsBase}(?:/|$)`]: { target: docsDev, ws: true },
    },
  },
  optimizeDeps: {
    entries: ["src/routes/**/*.tsx", "!src/routes/**/-*/**", "!src/routes/**/-*"],
    include: ["zustand", "zustand/middleware"],
    // Each glyph is standalone ESM. Adding one should not invalidate open pages.
    exclude: ["@hugeicons/core-free-icons"],
  },
  plugins: [
    paraglide(),
    tailwindcss(),
    tanstackStart({ server: { build: { inlineCss: true } } }),
    nitro({
      preset: "bun",
      devProxy: { [site.sitemapPath]: `${docsDev}${docsBase}` },
      publicAssets: [{ baseURL: docsBase, dir: docsAssets }],
      prerender: { routes: ["/robots.txt"], failOnError: true },
      hooks: {
        // Publish the sitemap at the site root so it can cover both Web and Docs.
        "vite:compile:before": ({ options }) =>
          copyFile(
            join(docsAssets, site.sitemapPath),
            join(options.output.publicDir, site.sitemapPath),
          ),
      },
      routeRules: {
        // Match the Docs server's cache policy for versioned build assets.
        [`${docsBase}/assets/**`]: {
          headers: { "cache-control": "public, max-age=31536000, immutable" },
        },
        // Every auth screen embeds the resolved locale, so never cache the HTML.
        "/": { headers: { "cache-control": "no-store" } },
        "/setup": { headers: { "cache-control": "no-store" } },
        "/sign-in": { headers: { "cache-control": "no-store" } },
        "/sign-up": { headers: { "cache-control": "no-store" } },
        "/forgot-password": { headers: { "cache-control": "no-store" } },
        "/magic-link": { headers: { "cache-control": "no-store" } },
        "/email-code": { headers: { "cache-control": "no-store" } },
        "/device": { headers: { "cache-control": "no-store" } },
        "/oauth/consent": { headers: { "cache-control": "no-store" } },
        "/invitations/**": { headers: { "cache-control": "no-store" } },
      },
    }),
    react(),
  ],
});
