import { defineConfig } from "@playwright/test";
import { availableParallelism } from "node:os";

const sharedWeb = process.env.E2E_LOCAL_WEB_ORIGIN && process.env.E2E_LOCAL_WEB_HOME;

export default defineConfig({
  testDir: "./specs",
  // Without a shared server, each Web worker would start Vite in the same checkout.
  workers: sharedWeb ? Math.min(3, Math.max(1, Math.floor(availableParallelism() / 2))) : 1,
  forbidOnly: Boolean(process.env.CI),
  timeout: 45_000,
  expect: { timeout: 12_000 },
  use: { trace: "retain-on-failure" },
  projects: [
    { name: "api", testMatch: "integration/api.spec.ts" },
    { name: "resources", testMatch: "integration/resources.spec.ts" },
    {
      name: "auth-api",
      testMatch: [
        "integration/auth-api.spec.ts",
        "integration/cloud-files.spec.ts",
        "integration/email-jobs.spec.ts",
      ],
    },
    {
      name: "auth",
      testMatch: ["journeys/setup.spec.ts", "journeys/auth-*.spec.ts", "journeys/files.spec.ts"],
      use: { browserName: "chromium" },
    },
    {
      name: "auth-ui",
      testMatch: "ui/auth-edge.spec.ts",
      use: { browserName: "chromium" },
    },
    {
      name: "web-journeys",
      testMatch: [
        "journeys/landing.spec.ts",
        "journeys/quickstart-copy.spec.ts",
        "journeys/workbench.spec.ts",
        "journeys/local-runs.spec.ts",
        "journeys/not-found.spec.ts",
      ],
      use: { browserName: "chromium" },
    },
    {
      name: "web-ui",
      testMatch: [
        "ui/layout-and-theme.spec.ts",
        "ui/workspace-nav.spec.ts",
        "ui/workbench-recovery.spec.ts",
      ],
      fullyParallel: true,
      use: { browserName: "chromium" },
    },
  ],
});
