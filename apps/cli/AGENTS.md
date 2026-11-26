# CLI and local runner

- Both npm commands use [the Node launcher](bin/kipivo.mjs). It loads the `kipivo.node` NAPI-RS addon (`crates/cli`) from the platform package in-process. In a checkout it can also load `apps/cli/dist/kipivo.node` or Cargo's target directory. Build it with `bun run kpdev turbo run build --filter=kipivo`.
- Keep CLI arguments and the authenticated loopback HTTP/SSE server in [crates/cli](../../crates/cli), credentials and clients in [crates/kipivo](../../crates/kipivo), and the SQLite store and fixed check executor in [crates/runner](../../crates/runner). Desktop and `kipivo list` read the same local history.
- Preserve compatibility with the [Web wire schemas](../../packages/runtime/src/runs.ts), one active check, a five-minute timeout, and 256 KiB of UTF-8 logs per run. Use a private temporary `KIPIVO_HOME` for manual runs.
- Run `cargo test --workspace`, `bun run --cwd apps/cli test`, `bun run kpdev smoke cli`, and `bun e2e core` when changing the protocol.
- CLI release tags use `cli-v<version>`. Match the CLI crate, launcher and its five optional dependency versions before tagging. The [release workflow](../../.github/workflows/release-cli.yml) builds and tests each target, publishes the platform packages before the launcher, and attaches their archives to the GitHub release. Configure npm publishing access for all six packages.
- Build the executable used in a platform package with `cargo build --locked --profile dist -p kipivo-cli --target <target-triple>`. Cargo writes it to `target/<target-triple>/dist/`.
