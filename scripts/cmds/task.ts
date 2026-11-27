import { defineCommand } from "citty";
import { execute } from "../internal/execute";
import { viteTaskArgs, viteTaskExecutable } from "../internal/vite-task";

export default defineCommand({
  meta: { name: "kpdev task", description: "Run Vite+ workspace tasks" },
  run({ rawArgs }) {
    execute(viteTaskExecutable(), viteTaskArgs(rawArgs));
  },
});
