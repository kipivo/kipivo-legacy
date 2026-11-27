export default {
  run: {
    tasks: {
      "workspace:dev": {
        command: "bun run dev",
        cache: false,
      },
      "workspace:build": {
        command: "bun run build",
        dependsOn: ["@kipivo/i18n#compile:production"],
        cache: {
          input: [
            {
              auto: true,
            },
            "!dist",
            "!dist/**",
          ],
          output: ["dist/**"],
        },
      },
      "workspace:typecheck": {
        command: "bun run typecheck",
        dependsOn: ["@kipivo/i18n#compile:production"],
        cache: {
          output: [],
        },
      },
      "workspace:ci:ui": {
        command: "bun run ci:ui",
        dependsOn: ["workspace:build"],
        cache: false,
      },
    },
  },
};
