![Kipivo — From spark to done.](assets/banner.svg)

Kipivo (/kɪˈpiːvoʊ/) gives developers AI bots that understand their projects, do the work, and show what they did.

[Quickstart](https://kipivo.com/docs/quickstart) · [Documentation](https://kipivo.com/docs) · [Repository guide](docs/README.md)

## Development

Bun is the workspace's JavaScript runtime. Vite+ uses Node.js for the task runner. Install [mise](https://mise.jdx.dev/getting-started.html) and run these commands from the repository root to use both pinned versions.

```sh
mise install --locked
mise exec -- bun install --frozen-lockfile
mise exec -- bun run kpdev dev
```

Open [Web](http://localhost:3000) or [Docs](http://localhost:3000/docs). See the [contributing guide](CONTRIBUTING.md) for commit conventions.

The workspace in `scripts/` provides `kpdev` after installation. Run `bun run kpdev --help` from the repository root to list development commands. Add `--help` after a command to see its options and subcommands. You can call `kpdev` directly when the repository's `node_modules/.bin` is on your `PATH`.

```sh
bun run kpdev test --help
bun run kpdev check
bun e2e
```

Use `bun run kpdev run --list` to list available scripts. Run a script by its `package.json` name, as in `bun run kpdev run format:check`.

Run `bun run kpdev clean --dry-run` to preview ignored build outputs, caches, and test reports. Run `bun run kpdev clean` to remove them.

With Rust installed, build the local runner with `bun run kpdev task build --filter=kipivo` and start it with `bun run kpdev runner serve`.

Run `bun run kpdev dev desktop` to open the offline task board in a native Tauri 2 window. See the [desktop guide](apps/desktop/AGENTS.md) for native prerequisites and packaging.

The [full end-to-end suite](docs/testing.md#end-to-end-tests) requires Docker. Prefix commands with `mise exec --` to use the pinned toolchain. Use `kpdev task` to run workspace tasks with Vite+, for example `bun run kpdev task build --filter=web`.

Pass the smoke target and its arguments directly, as in `bun run kpdev smoke web kipivo-web:ci`. Run `bun run kpdev smoke --help` for usage and options.
