import { paraglide } from "@kipivo/i18n/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { dedupe: ["react", "react-dom"] },
  plugins: [paraglide(), tailwindcss()],
  build: {
    outDir: "dist/public",
    rolldownOptions: {
      input: "ui/preferences.tsx",
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: "ui/preferences.js",
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith(".css"))
            ? "ui/preferences.css"
            : "assets/[name]-[hash][extname]",
      },
      onwarn(warning, warn) {
        // The status preferences bundle only runs in the browser.
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") warn(warning);
      },
    },
  },
});
