# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individual developers working in their own software checkout. They need to take a task from intent through execution and review the result before deciding what to do next.

## Product Purpose

Kipivo helps developers delegate work to AI bots that understand their projects. A successful delegation completes the task and gives the developer enough evidence to understand what happened and verify the outcome.

## Positioning

The product centers on project-aware AI delegation. Project context informs the work, and the result comes back with a record the developer can inspect. The workbench and local runner support that workflow by making task progress and check results visible.

## Operating Context

Kipivo's primary workspace runs in the browser. The desktop app provides an offline task board. The iOS and Android app checks connectivity and opens the Web workspace in the device browser.

- Developers sign in to Web Workbench to plan and track tasks. Personal boards follow the account across browsers, and team boards are shared with organization members. Desktop Workbench works offline and saves tasks on the device.
- Developers can run the checkout's `bun run check` through the local runner and inspect run status, logs, and the exit code. They can use the CLI or the development-only Local runs page.
- Self-hosted instances use Web, API, and PostgreSQL. An administrator completes first-time setup.

## Capabilities and Constraints

- The current workbench tracks tasks and the runner executes a repository check. The available bot actions, approval boundaries, and evidence required for delegated tasks are open product decisions.
- The local runner starts from a trusted checkout and accepts one active check at a time.
- The homepage and supported account pages provide English and Simplified Chinese. The browser stores the language preference. Translation coverage varies by route.

## Brand Commitments

- Product name is **Kipivo**. The existing tagline is **From spark to done.**
- Use the repository's [K mark](assets/logo.svg) and [banner](assets/banner.svg) as identity references. The [workspace design guide](docs/design/README.md) records how the existing mark is used.

## Evidence on Hand

- The [quickstart](apps/docs/content/docs/quickstart.mdx) and [local runner guide](apps/docs/content/docs/local-runner.mdx) document a reproducible check and how to inspect its output.
- The [workbench screenshot](docs/design/workbench.webp) shows the task board and progress. The [homepage run example](<apps/web/src/routes/(public)/-home/run-example.tsx>) illustrates passing and failing checks with sample output.

## Product Principles

1. Start with the developer's project context when delegating work.
2. Let developers follow a task from intent through execution and review.
3. Make the result verifiable. Show the outcome and give developers access to the evidence behind it.
4. Make it clear where work runs and where task data is stored.

## Accessibility & Inclusion

The [workspace design guide](docs/design/README.md) sets contrast targets of 4.5:1 for body text and 3:1 for control boundaries and focus indicators. Motion illustrations provide a static frame when the system requests reduced motion.
