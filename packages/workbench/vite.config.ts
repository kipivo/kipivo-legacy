export default {
  run: {
    tasks: {
      "workspace:typecheck": {
        command: "bun run typecheck",
        dependsOn: ["@kipivo/i18n#compile:production"],
        cache: {
          output: [],
        },
      },
      "workspace:test": {
        command: "bun run test",
        dependsOn: ["@kipivo/i18n#compile:production"],
      },
    },
  },
};
