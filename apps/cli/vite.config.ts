export default {
  run: {
    tasks: {
      "workspace:build": {
        command: "bun run build",
        cache: false,
      },
      "workspace:test": {
        command: "bun run test",
      },
      "workspace:ci:cli": {
        command: "bun run ci:cli",
        dependsOn: ["workspace:build"],
        cache: false,
      },
    },
  },
};
