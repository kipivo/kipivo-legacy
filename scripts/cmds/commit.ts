import { defineGroupCommand } from "../internal/command";

export default defineGroupCommand(
  { name: "kpdev commit", description: "Work with Git commit messages" },
  {
    lint: () => import("./commit/lint").then((module) => module.default),
  },
);
