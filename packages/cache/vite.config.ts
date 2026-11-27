export default {
  run: {
    tasks: {
      "workspace:typecheck": {
        command: "bun run typecheck",
        cache: {
          output: [],
        },
      },
    },
  },
};
