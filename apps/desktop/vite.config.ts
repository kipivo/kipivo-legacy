import { paraglide } from "@kipivo/i18n/vite";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const taskConfig = {
  run: {
    tasks: {
      "workspace:build": {
        command: "bun run --bun vite build",
        dependsOn: ["@kipivo/i18n#compile:production"],
        cache: {
          input: [
            {
              auto: true,
            },
            "!dist",
            "!dist/**",
            "!src/routeTree.gen.ts",
          ],
          output: ["dist/**", "src/routeTree.gen.ts"],
        },
      },
      "workspace:typecheck": {
        command: "bun run typecheck",
        dependsOn: ["@kipivo/i18n#compile:production"],
        cache: {
          output: [],
        },
      },
      "workspace:ci:desktop": {
        command: "bun run ci:desktop",
        dependsOn: ["workspace:build"],
        cache: false,
      },
    },
  },
};

export default defineConfig({
  ...taskConfig,
  resolve: { tsconfigPaths: true },
  plugins: [
    paraglide(),
    tailwindcss(),
    tanstackStart({ spa: { enabled: true, prerender: { outputPath: "/index.html" } } }),
    react(),
  ],
  server: { watch: { ignored: ["**/src-tauri/**"] } },
});
