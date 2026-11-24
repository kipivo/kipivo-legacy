# Local runner runtime

- [The connection helper](src/local/connection.ts) discovers the runner under `KIPIVO_HOME` (default `~/.kipivo`), validates `runner.json`, and attaches its token to loopback requests. Keep redirects disabled and requests time-limited; do not expose the token in browser data or logs.
- Only the [CLI](../../apps/cli/AGENTS.md) and a [Web](../../apps/web/AGENTS.md) server-only module may import `@kipivo/runtime/local/connection`. Browser-safe wire schemas live in [src/runs.ts](src/runs.ts) (`@kipivo/runtime/runs`); keep them free of Node APIs and storage details.
- Keep discovery compatible with the runner that writes the file. Test changes with `bun run kpdev test --filter=kipivo` and `bun run kpdev test e2e` using isolated runner state.
