# Desktop

Kipivo Desktop runs a local workbench in a MyGo 0.10 window. TanStack Start generates the SPA document from `src/routes/__root.tsx`, and MyGo embeds `dist/client`. Keep desktop routes under `src/routes/`, shared task behavior in `@kipivo/workbench`, and native services under `internal/`. Commit `src/mygo.ts` so the SPA can build without Go. Run `bun run --cwd apps/desktop generate` after changing a bound method or event.

The tray menu shows, hides, and quits Kipivo. Closing the main window hides it when the tray is available. Reopening Kipivo or completing browser sign-in restores that window. On macOS, the menu bar icon opens the tray menu. On Windows, left-click restores the window and right-click opens the menu. Linux uses the desktop environment's tray menu.

From the repository root, use `bun run kpdev dev desktop` for native development, `bun run kpdev turbo run build --filter=desktop` for the static frontend, and `bun run kpdev desktop bundle` to package the native app. Use the Go version pinned in `mise.toml`. MyGo writes native builds under `apps/desktop/build/<platform>/` and compiles by default with CGO disabled. Running the app requires the platform WebView. Linux sign-in also requires libsecret and a running Secret Service.

The MyGo build stores workbench tasks in its WebView origin. The development switch from Tauri starts with a new local workbench and may require signing in again.

Run `bun run kpdev turbo run 'desktop#ci:desktop'` for the SPA build, Go vet and tests, and a Linux bundle. On macOS, use the bundled `Kipivo.app` to check browser sign-in and relaunch it to check session restore.
