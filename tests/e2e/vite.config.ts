export default {
  run: {
    tasks: {
      "workspace:typecheck": {
        command: "bun run typecheck",
        cache: {
          output: [],
        },
      },
      "workspace:ci:auth-api": {
        command: "bun run ci:auth-api",
        dependsOn: ["api#workspace:build", "web#workspace:build"],
        cache: false,
      },
      "workspace:ci:auth": {
        command: "bun run ci:auth",
        dependsOn: ["api#workspace:build", "web#workspace:build"],
        cache: false,
      },
      "workspace:ci:auth-ui": {
        command: "bun run ci:auth-ui",
        dependsOn: ["api#workspace:build", "web#workspace:build"],
        cache: false,
      },
      "workspace:ci:integration": {
        command: "bun run ci:integration",
        dependsOn: ["api#workspace:build"],
        cache: false,
      },
      "workspace:ci:web-e2e": {
        command: "bun run ci:web-e2e",
        dependsOn: ["kipivo#workspace:build", "@kipivo/i18n#compile:production"],
        cache: false,
      },
      "workspace:ci:web-ui": {
        command: "bun run ci:web-ui",
        dependsOn: ["@kipivo/i18n#compile:production"],
        cache: false,
      },
    },
  },
};
