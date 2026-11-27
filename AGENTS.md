# Kipivo repository instructions

Use domain directories and lowercase `kebab-case` filenames; do not repeat the enclosing domain in each filename. See the [file naming guide](docs/file-naming.md) for components, hooks, test suffixes, routes, and exceptions.

Use Conventional Commits for new commits: `type(scope): subject`, with an optional scope. Follow the [commit guide](CONTRIBUTING.md) for types, examples, and checks.

## Workspace guides

Start with the guide for the workspace you are changing. Commands in these guides run from the repository root unless noted otherwise.

- **Applications:** [Web](apps/web/AGENTS.md), [API server](apps/api/AGENTS.md), [CLI and local runner](apps/cli/AGENTS.md), [Mobile](apps/mobile/AGENTS.md), [Desktop](apps/desktop/AGENTS.md), [Storybook](apps/storybook/AGENTS.md).
- **Contracts and access:** [Public API contract](packages/contract/AGENTS.md), [oRPC client and server](packages/orpc/AGENTS.md), [Account schemas](packages/account/AGENTS.md), [Admin directory](packages/admin/AGENTS.md), [RBAC rules](packages/rbac/AGENTS.md), [Access workflows](packages/core/AGENTS.md).
- **Server resources:** [Authentication](packages/auth/AGENTS.md), [Database](packages/db/AGENTS.md), [Redis cache](packages/cache/AGENTS.md), [Object storage](packages/storage/AGENTS.md), [Local runner runtime](packages/runtime/AGENTS.md).
- **Shared foundations:** [Environment validation](packages/env/AGENTS.md), [Logging](packages/logger/AGENTS.md), [TypeScript presets](packages/tsconfig/AGENTS.md), [Web UI and icons](packages/ui/AGENTS.md), [Web i18n](packages/i18n/AGENTS.md).

## Task guides

Use the directory guide for Kipivo conventions and the linked skill for framework mechanics. Follow the installed dependency versions; upstream examples are not instructions to add tools or replace the project architecture.

| Task                                             | Directory guide                                                            | Framework skill                                                                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web server function                              | [Web](apps/web/AGENTS.md)                                                  | [Start core](.agents/skills/start-core/SKILL.md), then [server functions](.agents/skills/server-functions/SKILL.md)                                     |
| React rendering or component design              | [Web](apps/web/AGENTS.md) · [Shared UI](packages/ui/README.md)             | [React performance](.agents/skills/vercel-react-best-practices/SKILL.md) · [Component composition](.agents/skills/vercel-composition-patterns/SKILL.md) |
| HTTP route or public procedure                   | [API](apps/api/AGENTS.md)                                                  | [Hono](.agents/skills/hono/SKILL.md) for the HTTP layer                                                                                                 |
| Auth configuration, sessions, or auth tables     | [Auth](packages/auth/AGENTS.md) · [Database](packages/db/AGENTS.md)        | [Better Auth](.agents/skills/better-auth-best-practices/SKILL.md) for the adapter and sessions                                                          |
| Route loaders, search params, or navigation      | [Web](apps/web/AGENTS.md)                                                  | [TanStack Router](.agents/skills/tanstack-router-best-practices/SKILL.md)                                                                               |
| Shared shadcn components                         | [Shared UI](packages/ui/README.md) · [Storybook](apps/storybook/README.md) | [shadcn](.agents/skills/shadcn/SKILL.md) with the existing `base-nova` configuration                                                                    |
| PostgreSQL schema or query changes               | [Database](packages/db/AGENTS.md)                                          | [Postgres and Drizzle](.agents/skills/postgres-drizzle/SKILL.md)                                                                                        |
| Web build configuration or Vite plugins          | [Web build config](apps/web/vite.config.ts)                                | [Vite](.agents/skills/vite/SKILL.md)                                                                                                                    |
| Task dependencies, caching, or workspace filters | Root toolchain and CI rules below                                          | [Vite Task](https://viteplus.dev/guide/run)                                                                                                             |

## Toolchain

- Use the Bun and Node.js versions pinned in root `mise.toml`. Keep the Bun pin aligned with `packageManager` in `package.json` and the Web and API Docker base images. Run `mise install --locked` and `mise exec -- bun install --frozen-lockfile` from the repository root.
- Declare dependencies in the workspace that imports them. Use `workspace:*` for local packages and `catalog:` for Hono, Zod, Vite, and Vitest. Edit catalog versions in the root manifest and update `bun.lock` when dependencies change.
- Use `kpdev` for repository workflows such as `bun run kpdev check`. Run workspace builds with Vite Task, for example `bun run kpdev task build --filter=api`. Use `bun x oxfmt <paths>` to format changed files with the root Oxfmt configuration, including SVGs under `assets/`.

## Workspace boundaries

- Keep app code in `apps/<app>` and reusable code in `packages/<package>`. App package names use their directory names, with `apps/cli` named `kipivo`. Its Node launcher exposes `kipivo` and `kpvo` and starts the platform-specific Rust executable.
- The Cargo workspace includes the Tauri 2 application in `apps/desktop/src-tauri` and the CLI, clients, and runner in `crates/`. Commit `Cargo.lock`. A future sandbox crate belongs under `crates/sandbox`.
- Keep repository tooling in the private `kpdev` workspace. Use `scripts/kpdev.ts` for the CLI entry, `scripts/cmds/` for command definitions, `scripts/internal/` for shared implementation, `scripts/check/` for repository checks, `scripts/ci/` for CI planning, and `scripts/smoke/` for smoke tests.
- Import another workspace's code through its package exports. Keep single-app features in their app. Extract shared rules when a second app needs them.
- Use `@kipivo/orpc/client` and `@kipivo/orpc/errors` in browser code. Server-only exports in Web belong in `.server.ts` or `.server.tsx` modules with a side-effect import of `@tanstack/react-start/server-only`. Public contracts use shared schemas, and core use cases receive repository operations through interfaces. The [workspace lint rule](scripts/check/workspace-lint.ts) checks these direct imports and re-exports, including type-only dependencies.
- Put Web page layouts in `apps/web/src/layouts/`. Register layouts and keep guards and page-specific views in their owning group under `apps/web/src/routes/`. Put domain logic in `apps/web/src/features/<feature>/`. Group Web feature components under `apps/web/src/components/<feature>/` and keep common page components at the root of `components/`. TanStack generates `apps/web/src/routeTree.gen.ts` during Web builds and type checks.
- Use `@kipivo/runtime/runs` for local run schemas. Import `@kipivo/runtime/local/connection` only in a Web `.server.ts` module marked with `@tanstack/react-start/server-only`.
- Add Hono route groups under `apps/api/src/routes/` and mount them in `apps/api/src/app.ts`. Define the public API in `packages/contract` and keep the typed client and server procedures in `packages/orpc`. Keep the local runner schemas and connection helpers in `packages/runtime`. Use the existing logger adapters to carry the Hono request ID into oRPC.
- Share Web components through `@kipivo/ui` component exports. Use Tailwind utilities and the shared semantic tokens for styling. Add examples and interaction states in `apps/storybook/src/`. See the [UI guide](packages/ui/README.md) and [Storybook guide](apps/storybook/README.md).

## Environment and startup

- Put environment presets in the owning workspace's `src/env.ts`, using the package name for the preset. Apps compose presets with `extends` and read them with `createEnv(appEnv)` from `@kipivo/env`. Web exposes public Vite settings from `src/env.ts` and reads runtime settings through its `getServerEnv()` server-only function.
- Use the shared server packages' `/factory` exports when an app owns resource lifecycle and their `/env` exports for presets and validation. The package root provides the environment-configured instance for standalone use. See the [architecture guide](docs/architecture.md).
- Keep API startup in `apps/api/src/server.ts`. Validate configuration, run migrations if enabled, then create runtime resources and serve requests. Startup migrations default to off. Railway sets `DB_MIGRATE_ON_START=true`. Nitro closes resources on shutdown. `/healthz` reports liveness and `/readyz` checks PostgreSQL and the auth tables.
- After changing the Drizzle schema, run `bun run kpdev db generate --name=<change>` and review the SQL. Include the generated migration and its metadata under `packages/db/drizzle/`. See the [database guide](docs/auth.md).

## Validation

Use `bun run kpdev check` for formatting, lint, CI planner tests, Drizzle metadata, TypeScript, Knip, and unit tests. Run additional checks for the affected behavior.

| Area                                 | Check                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Full local end-to-end suite          | `bun e2e` with Docker running                                                                   |
| Web, CLI runner, or public API flows | `bun e2e core` (core journeys) and `bun e2e ui` (boundary UI)                                   |
| Shared UI and Storybook              | `bun run kpdev test stories` and `bun run kpdev test ui`                                        |
| Database and Auth                    | `bun run kpdev test auth` with `TEST_DATABASE_URL` pointing to a disposable PostgreSQL database |
| Redis and S3                         | `bun run kpdev test resources` with Docker running                                              |
| CI selection                         | `bun test scripts/ci/plan.test.ts` and `bun scripts/ci/plan.ts --base <sha> --head <sha>`       |

The [testing guide](docs/testing.md) covers browser installation, test services, and image smoke checks.

## CI and deployment

- When a release adds data uploads, a third-party data recipient, or a permission, document the behavior where the user acts, set the release defaults to match, and test the actual data flow or authorization decision.
- Use `next` as the development and Railway deployment branch. Create PRs only when requested. Declare execution dependencies in the owning workspace's `vite.config.ts` and CI selection rules in `scripts/ci/inputs.ts`. The CI planner selects PR jobs from Git changes and workspace dependencies. Pushes to `canary` select affected jobs and images from the merge base with `origin/next`. Pushes to `next` select affected jobs and images using the push’s `before` commit. Both fall back to the full suite when the comparison cannot be resolved. Pushes to `main` and manual CI runs run the full suite. Register framework entry points in `knip.json` when Knip cannot infer them.
- Build the Web, API, and `.railway/gateway/Dockerfile` images from the repository root. When runtime dependencies change, check the corresponding service's watch paths in `.railway/railway.ts`. Keep the gateway independent of Web/API startup and public domain bindings. Verify gateway changes with `bun run kpdev smoke gateway`. Its health check is `/gateway-healthz`. Preview infrastructure changes with `railway config plan`. See the [deployment steps](apps/docs/content/docs/self-hosting.mdx#railway).
