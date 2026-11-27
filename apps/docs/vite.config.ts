import settings from "@kipivo/i18n/settings" with { type: "json" };
import { site } from "@kipivo/shared/site";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import { docsBase, docsPort, guideUrl } from "./mount.ts";

const taskConfig = {
  run: {
    tasks: {
      "workspace:dev": {
        command: "bun run dev",
        cache: false,
        dependsOn: ["@kipivo/i18n#compile:production"],
      },
      "workspace:build": {
        command: "bun run build",
        dependsOn: ["@kipivo/i18n#compile:production"],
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
    },
  },
};

export default defineConfig({
  ...taskConfig,
  base: `${docsBase}/`,
  resolve: { tsconfigPaths: true },
  server: { host: "127.0.0.1", port: docsPort, strictPort: true },
  plugins: [
    fumadocsMdx({ index: false }),
    tailwindcss(),
    tanstackStart({
      // The router rewrite owns the public mount path and its slashless home URL.
      router: { basepath: "/" },
      server: { build: { inlineCss: true } },
    }),
    nitro({
      preset: "bun",
      prerender: {
        routes: [
          // Policy pages are linked from Web and stay outside the Docs sidebar.
          ...settings.locales.flatMap((locale) => [
            guideUrl([], locale),
            guideUrl(["terms"], locale),
            guideUrl(["privacy"], locale),
          ]),
          `${docsBase}/search.json`,
          `${docsBase}${site.sitemapPath}`,
        ],
        crawlLinks: true,
        failOnError: true,
        // These links belong to the main site. The Docs home is seeded above.
        ignore: [/^\/$/, "/api/", "/workbench"],
      },
    }),
    react(),
  ],
});
