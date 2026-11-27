export default {
  run: {
    tasks: {
      "workspace:typecheck": {
        command: "bun run typecheck",
        dependsOn: ["compile:production"],
        cache: {
          output: [],
        },
      },
      "workspace:test": {
        command: "bun run test",
        dependsOn: ["compile:production"],
      },
      "compile:production": {
        // Match Paraglide's Vite production runtime so consumers share the catalog.
        command:
          "bun run compile --is-development false --is-server \"import.meta.env?.SSR ?? typeof window === 'undefined'\"",
        cache: {
          input: [
            { auto: true },
            "!generated",
            "!generated/**",
            "!project.inlang/cache",
            "!project.inlang/cache/**",
          ],
          output: ["generated/**"],
        },
      },
    },
  },
};
