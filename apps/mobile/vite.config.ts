export default {
  run: {
    tasks: {
      "workspace:build": {
        command: "bun run build",
        cache: {
          input: [
            {
              auto: true,
            },
            "!dist",
            "!dist/**",
          ],
          output: ["dist/**"],
          env: ["EXPO_PUBLIC_*"],
        },
      },
      "workspace:typecheck": {
        command: "bun run typecheck",
        cache: {
          output: [],
        },
      },
      "workspace:test": {
        command: "bun run test",
      },
    },
  },
};
