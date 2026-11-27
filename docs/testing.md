# Testing

`bun run kpdev check` runs formatting, lint, TypeScript, Knip, and the Bun and Vitest tests. `bun run kpdev lint` checks workspace import boundaries and runs the rule's examples with Bun. Web generates its route types using Vite without making a production bundle. Use `bun run kpdev knip` for the workspace usage analysis alone.

Workspace unit tests run Vitest with worker threads under Bun. Vitest 5.1.1 uses Node’s IPC channel `unref()` method in its default forks pool.

## Test standards

Choose the smallest test that can observe the behavior being protected. Extend a focused test that already covers the same contract when possible.

| Behavior                                                                | Test layer                                                                                                              |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Domain rules, data validation, and handler responses                    | Workspace Bun or Vitest tests that call the public function or HTTP handler                                             |
| Component states, keyboard and focus behavior, and responsive layout    | [Storybook stories and browser checks](#component-tests)                                                                |
| Sessions, migrations, and resource adapters with real dependencies      | [Auth and database tests](#database-and-authentication-tests) or [resource tests](#resource-tests)                      |
| Core cross-page/cross-service user journeys (no pixel assertions)       | [Playwright end-to-end journeys](#end-to-end-tests) (`tests/e2e/specs/journeys/`)                                       |
| Page-level boundary UI, overflow, focus, and storage recovery           | [Playwright boundary UI checks](#end-to-end-tests) (`tests/e2e/specs/ui/`, advisory in CI)                              |
| Runtime files, container startup, and routing between deployed services | [Production image smoke checks](#api-production-image-smoke-test) and [topology smoke](#production-topology-smoke-test) |

For a regression, reproduce the reported outcome at the affected entry point. Preserve the request shape, stored state, or event order that caused it, and substitute test values for credentials and personal data. When the affected revision can be replayed, verify that the focused check fails at the assertion for the reported behavior. Run the same check against the fix and confirm that it passes. Record the command and results with the change, including any conditions you could not reproduce.

Use disposable state for real dependencies and local fixtures for third-party responses. For timing failures, control the event order in the fixture and wait for an observable state. Use Playwright's web-first assertions or `expect.poll` for asynchronous results, and advance a controlled clock when browser timers drive the transition. The [local runner tests](../tests/e2e/specs/journeys/local-runs.spec.ts) exercise both techniques.

Keep `tests/e2e/specs/journeys/` focused on user-visible end-to-end outcomes; do not add pixel-level `getBoundingClientRect` assertions to core journeys. Put page-level responsive overflow, theme transition, keyboard focus, and storage recovery regressions in `tests/e2e/specs/ui/`, and prefer Storybook component tests for isolated control states.

## CI job selection

Every pull request runs `check` in parallel with a lightweight `changes` job. The planner uses Git changes, direct path rules, and workspace dependencies to select jobs for the checked-out merge commit. Selected jobs run their tasks through Vite+. When either CLI smoke or Web E2E is selected, `cli-build` builds one Linux CLI for that workflow run. Each selected suite downloads it. Web E2E also generates the i18n catalog before starting Playwright.

| Affected consumer | Additional jobs                                                               |
| ----------------- | ----------------------------------------------------------------------------- |
| Mobile            | `mobile` (iOS and Android Expo exports)                                       |
| Desktop / Rust    | `desktop` (SPA build, Cargo checks, Clippy, and workspace tests)              |
| Storybook         | `ui`                                                                          |
| Web               | `ui`, `auth-api`, `auth`, `auth-ui`, `web-e2e`, `web-ui`, Web image           |
| API               | `auth-api`, `auth`, `auth-ui`, `e2e`, API image                               |
| CLI (`kipivo`)    | `cli`, `web-e2e`                                                              |
| `tests/e2e`       | Scoped by touched spec (`e2e`/`auth-api`/`auth`/`auth-ui`/`web-e2e`/`web-ui`) |

The [CI input rules](../scripts/ci/inputs.ts) define direct path triggers and workspace dependency boundaries. For example, Web and its shared libraries select the Storybook checks. Define execution dependencies in each workspace's `vite.config.ts`. Root and existing workspace `README.md` / `AGENTS.md` files and Markdown under `docs/` only require `check` when changed on their own. CI configuration, lockfiles, shared root tooling, and unmapped paths trigger a full task run. When Git or the planner cannot determine the scope, the planner runs the full suite and reports the error.

Web tracks the oRPC client sources and the browser-safe Auth exports `@kipivo/auth/errors`, `@kipivo/auth/native`, and `@kipivo/auth/oauth-scopes`. The API also tracks the server-side Auth implementation and oRPC procedures. Changes to the shared public contract select both applications.

The `ci:image:*` rules in [scripts/ci/inputs.ts](../scripts/ci/inputs.ts) match Dockerfiles, image smoke scripts, and gateway configuration. `.dockerignore` selects all four images. The Web, API, and Docs image rules also follow their workspace dependencies. GitHub Actions and the local smoke runner build and test the selected images.

Pushes to `next` select affected tests and image checks using the push’s `before` commit and the new head. Changes from earlier failed or cancelled pushes are outside that range. Pushes to `canary` select affected tests and image checks from the merge base with `origin/next`. A missing ref or comparison error triggers a full run, including on a first `next` push with an all-zero `before` SHA. Pushes to `main` and manual `workflow_dispatch` runs always use the full plan. Automatic topology smoke and Railway deployment run only on `next`.

A newer run cancels the older run on the same PR. Image builds use independent matrix entries with fail-fast disabled. The stable `CI result` check requires `changes`, `check`, and every selected blocking job to succeed. Configure branch protection to require `CI result`. The `changes` summary records the base commit when available and explains which jobs were selected.

Storybook component interactions and browser checks are required through `ui` for Web changes. The `e2e` job gates CI on API and resource integrations, `auth-api` gates CI on authentication and email integration tests, and `web-e2e` gates CI on core Web user journeys (`specs/journeys/`). The `auth` job gates CI on core browser authentication journeys, including first-admin setup, sign-in redirects, account recovery, and native authorization. Account, device, and organization settings interactions run in `auth-ui`. `Auth UI E2E (advisory)` and `Web UI E2E (advisory)` run boundary UI regressions (`specs/ui/`) in parallel as non-blocking jobs and upload failure traces to `auth-ui-test-results` and `web-ui-playwright-results`. Railway's **Wait for CI** still waits for the workflow to finish.

Reproduce and test the plan locally:

```sh
bun scripts/ci/plan.ts --base <base-sha> --head <head-sha>
bun scripts/ci/plan.ts --full
bun test scripts/ci/plan.test.ts
```

The planner tests also run as part of `bun run kpdev check`. The `changes` job runs the planner with Bun and reads the workspace manifests in the current checkout, so check out the target head before reproducing a CI plan. Use `bun run kpdev smoke plan` to include local edits in a smoke plan.

For a local iteration, `bun run kpdev check --changed` checks formatting and validates affected workspaces and their dependents. It uses the local upstream merge base when available, or accepts `--base <ref>` to compare against a specific branch or commit. Changes to shared tooling and the lockfile run the full suite.

## CI caches

The workflow uses `.github/actions/setup-workspace` to install the pinned Bun and Node.js versions and restore caches through GitHub Actions:

- Bun's global package cache (`~/.bun/install/cache`) is shared between jobs for the same runner OS, architecture, Bun version, install filter, and lockfile. A version-matched fallback can supply unchanged packages after a lockfile update. CLI smoke installs only the root and `kpdev` workspaces and skips the Vite caches.
- Vite Task artifacts (`node_modules/.vite/task-cache`) and Vite's prebundle caches are saved per job and commit. Restore keys reuse the latest matching cache for the same toolchain and dependency files. Vite Task and Vite validate their own inputs before reusing entries.
- `cli-build` and Desktop use separate Cargo caches. The Desktop job also installs rustfmt, Clippy, and the Linux Tauri system libraries and runs the workspace tests. Run `cargo test --workspace` locally after installing the [desktop prerequisites](../apps/desktop/AGENTS.md).
- Vite's disk cache accelerates dependency prebundling in the development server and related test tooling. Vite Task restores production build outputs declared in `vite.config.ts`. The component browser suite builds through Vite Task so it can reuse cached build artifacts.
- Browser jobs share a Chromium headless shell cache keyed by Playwright version, runner OS, and architecture. Each browser job ensures the browser is present and installs system dependencies only if Chromium cannot launch. The `auth-api` job uses Playwright’s API request runner and skips browser setup.
- Docker uses Buildx's GitHub Actions layer cache, with separate scopes for the Web, API, and gateway images. Built images are loaded locally for the existing smoke checks.

Each image job checks the final filesystem for checkout and dotenv files outside third-party dependencies before running its smoke test.

GitHub Actions stores these caches using the workflow's existing access. A cache miss runs the normal install/build path. To reset a cache after changing its layout, increment the `bun-v1` or `vite-plus-v1` prefix in the shared action, or change the corresponding Docker cache scope.

## Build benchmark

The [build benchmark workflow](../.github/workflows/build-benchmark.yml) runs on pushes to `codex/vite-plus`. It compares the checked-out commit with a pinned Turbo baseline on one Linux runner. Docs runs on its own. The Web run includes its Docs dependency. Each cold run starts with an empty task cache and fresh build outputs, then repeats the same command for the warm run.

The job summary reports three-run medians and counts Paraglide cache hits separately from application task hits. The `build-benchmark` artifact contains the individual timings and build logs.

## Component tests

Run `bun run kpdev test ui install` once, then `bun run kpdev test stories` to run all Storybook stories as Chromium component tests through the Vitest addon. The same tests can be run and watched from Storybook's sidebar testing widget.

Run `bun run kpdev test ui` to check the Storybook application in Chromium in both light and dark themes. Playwright builds and serves it on loopback port 4384. The suite protects core interactions, accessible labels and descriptions, native Controls and Docs, narrow screens, and browser-composited color contrast without backend services. `bun run kpdev task build --filter=storybook` verifies the static build. See the [component stories guide](../apps/storybook/README.md). CI runs both suites in the `ui` job.

## End-to-end tests

With workspace dependencies installed and a local Docker engine running, run the full end-to-end suite from the repository root.

```sh
bun e2e
```

This checks Docker, installs the Playwright Chromium headless shell if needed, builds the API, Web and CLI, and runs every Playwright project (`api`, `resources`, `auth-api`, `auth`, `auth-ui`, `web-journeys`, `web-ui`) against the local build. The command starts PostgreSQL 17 on a random loopback port and removes its container and volume on exit. Set `TEST_DATABASE_URL` to reuse an existing disposable PostgreSQL server with permission to create databases. The resource tests manage their own Redis container.

To run just the API checks and core Web journeys, or only the boundary Web UI regressions, use the focused entry points:

```sh
bun e2e install --only-shell
bun e2e core
bun e2e ui
```

The three local E2E commands share one Vite server across Playwright workers. They use half the available CPU cores, rounded down, with a minimum of one worker and a maximum of three. To reproduce a failure serially, append `--workers=1`.

Playwright starts a built API on loopback port 4381 for HTTP checks. The Web development server and each runner use ephemeral ports. The runner tests use the built CLI and give each test a fresh SQLite database, temporary checkout, and controlled check script. CI retains traces when tests fail.

Assert user-visible outcomes with accessible locators. Use viewport sizes to set up layout scenarios and measure overflow against the layout width available after the browser reserves scrollbar space. Use a JavaScript-disabled browser context to check server-rendered fallbacks.

Use the Playwright page clock for browser timers. The local-run tests wait for the CLI result, then advance the clock to trigger the next UI poll. Process readiness and Redis expiry are checked against the actual services, not the browser clock.

## Resource tests

```sh
bun run kpdev test resources
```

This command uses Docker to start a temporary `redis:8-alpine` container on a random loopback port and removes it on exit. If the container exits before readiness, the suite reports its recent logs. The S3 client cancellation test uses a local HTTP server. CI runs the `api` and `resources` projects together in the blocking integration job.

## Database and authentication tests

Install Chromium with `bun e2e install`, set `TEST_DATABASE_URL` to a disposable PostgreSQL database, then run `bun run kpdev test auth`. The suite starts the built Web and API on ephemeral loopback ports with API startup migrations enabled, and runs the auth projects in parallel across isolated databases. It verifies registration, session cookies, origin checks, concurrent role changes, and the browser account management flow. The auth specs create and drop their own databases on the same server, so the test role needs `CREATEDB`. In CI the `auth-api` job and the `auth` and `auth-ui` jobs each receive their own tmpfs-backed PostgreSQL service. See the [database setup](auth.md).

## Smoke tests for changed targets

Preview the selected checks and their reasons, then build and test the affected targets:

```sh
bun run kpdev smoke plan
bun run kpdev smoke plan --base HEAD --json
bun run kpdev smoke changed --build
```

`--json` prints a single plan with the full base commit SHA, selected targets and their reasons, and the images required by those targets.

Both commands compare the working tree, including staged and untracked files, with the merge base of the checked-out branch and the locally known default branch on `origin`. If that ref is unavailable, they try the branch upstream and then `HEAD`. Pass `--base <ref>` to choose another comparison. Planning does not require Docker. A selected topology check builds all four images required by Compose. Individual image checks and topology reuse the same build when both are selected.

## Web and Docs production image smoke tests

Build and test both images from the repository root with Docker running.

```sh
docker build -f apps/web/Dockerfile -t kipivo-web:ci .
bun run kpdev smoke web kipivo-web:ci
docker build -f apps/docs/Dockerfile -t kipivo-docs:ci .
bun run kpdev smoke docs kipivo-docs:ci
```

## API production image smoke test

Run with Docker running locally, Bun available, and workspace dependencies installed.

```sh
docker build -f apps/api/Dockerfile -t kipivo-api:ci .
bun run kpdev smoke api
```

Pass an image tag or ID as the first argument to test a different local build. Use the checkout the image was built from so its migration journal matches the image.

The API image job runs this script against a disposable PostgreSQL 17 container on a dedicated Docker network. With a configured but empty database and the migration switch unset, setup initialization stops startup without modifying the schema. Without database/auth configuration the API still serves `/healthz`. The script verifies that invalid Auth, Redis, and S3 settings stop startup before any migrations run. With valid settings and migrations enabled, two consecutive starts reach `/readyz` with status `200`. The first creates the auth tables and migration ledger. The second leaves the ledger unchanged and runs the API Playwright project. The script also checks the standalone migration command and verifies that invalid PostgreSQL credentials cause startup to fail when migrations are enabled.

## Verify running services

```sh
bun scripts/smoke/web.ts https://<web-domain> --production
E2E_API_ORIGIN=https://<api-domain> bun run --bun --cwd tests/e2e test:e2e --project=api
```

The Web check covers the SSR home page, stylesheet, logo, `/healthz`, and the production `404` for local tasks. The API test checks `/healthz`, calls `system.ping` through the typed oRPC client, and verifies unknown HTTP and RPC paths return `404`.

For a local Web production build, run `bun run kpdev task build --filter=web` and `bun run kpdev start`. Then run `bun scripts/smoke/web.ts http://127.0.0.1:3000 --production`.

## Gateway production image smoke test

Run with Docker and the Compose plugin available locally.

```sh
docker build -f .railway/gateway/Dockerfile -t kipivo-gateway:ci .
bun run kpdev smoke gateway
```

Pass a local image tag or ID as the first argument to check another build. CI runs the same script for the gateway image matrix entry. Compose starts the built gateway and `oven/bun:1.4.5-slim` mock upstreams on an isolated network and waits for their health checks. The script runs the Bun assertions inside the mock service, prints service logs on failure, and removes the Compose project on exit. The checks cover routing boundaries, production local-route rejection, gateway health, HTTPS forwarding, HTML compression, and preservation of query strings, POST bodies, Host, Origin, cookies, Set-Cookie, and upstream security headers.

## Production topology smoke test

Pushes to `next` that select image checks or change topology inputs run **Topology smoke (advisory)**. CI calls the same **Production topology smoke** workflow available for manual runs. Docker Bake builds the four targets from the Compose file and reads the existing image job caches. To run the same checks locally, build the images and run the smoke script with Docker Compose available.

```sh
docker build -f .railway/gateway/Dockerfile -t kipivo-gateway:topology .
docker build -f apps/web/Dockerfile -t kipivo-web:topology .
docker build -f apps/api/Dockerfile -t kipivo-api:topology .
docker build -f apps/docs/Dockerfile -t kipivo-docs:topology .
bun run kpdev smoke topology
```

Compose pulls any missing PostgreSQL, Redis, and Bun images in parallel, then starts the real gateway, Web, and API images with disposable PostgreSQL and Redis on an internal network. After the services are healthy, a one-shot Bun container calls the gateway over HTTP to check readiness, Web's redirect before setup, first administrator creation, sign-in, the account session over RPC, and session revocation. It then runs the existing production SSR and asset checks through the gateway. The script prints service logs on failure and removes the containers, network, and database volume on exit.
