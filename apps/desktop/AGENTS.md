# Desktop

Kipivo Desktop runs a local workbench in a Tauri 2 window. TanStack Start generates the SPA document from `src/routes/__root.tsx`. The Tauri build embeds `dist/client`, including the generated `index.html`. Keep desktop routes under `src/routes/` and shared task behavior in `@kipivo/workbench`. Workbench tasks are stored in the installed application's WebView profile.

The native tray menu in `src-tauri/src/tray.rs` shows, hides, and quits Kipivo. When the tray is available, closing the main window hides it. Reopening Kipivo or completing browser sign-in restores that window. On macOS, the menu bar icon opens the tray menu. On Windows, left-click restores the window and right-click opens the menu. Linux uses the desktop environment's tray menu.

Personal settings opens on demand in a separate Tauri window labeled `settings`. Both windows load the same SPA entry. The native window label selects the screen and its capabilities. The settings window has its own minimum size in `src-tauri/tauri.conf.json`. Reopening it focuses the existing instance.

The Tauri commands `list_runs` and `get_run` read the local runner history through the `kipivo-runner` crate. They open `runs.sqlite` under `KIPIVO_HOME` (default `~/.kipivo`) in read-only mode. A stopped runner's history remains available. A new profile returns an empty list. The Tauri commands `list_local_files`, `import_local_file`, and `delete_local_file` store imported files under `$KIPIVO_HOME/files/` and index their metadata in `$KIPIVO_HOME/desktop.sqlite` (WAL mode, 25 MiB limit per file). Browser sign-in stores the session for the configured Web origin in the OS credential store. Linux requires a running Secret Service.

From the repository root, use `bun run kpdev dev desktop` for native development, `bun run kpdev turbo run build --filter=desktop` for the static frontend, and `bun run kpdev desktop bundle` for a native package on the current OS. Native development and packaging require Rust and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for the target OS. On macOS the application and disk image are written under `target/release/bundle/` at the repository root.

For a consistent signing identity across local macOS updates, set `bundle.macOS.signingIdentity` in a local `apps/desktop/src-tauri/tauri.macos.conf.json` and install the signed `target/release/bundle/macos/Kipivo.app`. Keep a machine-specific configuration out of version control using the repository's Git exclude file.

Run `bun run kpdev turbo run 'desktop#ci:desktop'` for the SPA build, Rust formatting, Clippy, and workspace tests. On macOS, launch the bundled `Kipivo.app` to exercise the browser callback registered with Launch Services.
