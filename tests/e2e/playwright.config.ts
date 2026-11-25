import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./specs",
  // Docker fixture startup/teardown can interrupt Chromium module loads on Linux.
  workers: 1,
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
      testMatch: ["journeys/setup.spec.ts", "journeys/auth.spec.ts", "journeys/files.spec.ts"],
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
