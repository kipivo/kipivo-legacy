# Desktop

Kipivo Desktop runs a local workbench in a Tauri 2 window. TanStack Start generates the SPA document from `src/routes/__root.tsx`. The Tauri build embeds `dist/client`, including the generated `index.html`. Keep desktop routes under `src/routes/` and shared task behavior in `@kipivo/workbench`. Workbench tasks are stored in the installed application's WebView profile.

From the repository root, use `bun run kpdev dev desktop` for native development, `bun run kpdev turbo run build --filter=desktop` for the static frontend, and `bun run kpdev desktop bundle` for a native package on the current OS. Native development and packaging require Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for the target OS. On macOS the application and disk image are written under `apps/desktop/src-tauri/target/release/bundle/`.
