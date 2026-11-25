import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { changedPaths, workingTreeBase } from "../internal/git-changes";

export function planChangedChecks(root: string, ref?: string) {
  let paths: string[];
  try {
    paths = changedPaths(root, workingTreeBase(root, ref));
  } catch (error) {
    if (ref !== undefined) throw error;
    return { full: "Git history is unavailable." } as const;
  }

  const files: string[] = [];
  const workspaces = new Map<string, string>();
  let database = false;
  for (const path of paths) {
    const owner = /^(?:apps|packages|tests)\/[^/]+(?=\/)/.exec(path)?.[0];
    if (owner) {
      if (!workspaces.has(owner)) {
        try {
          const { name } = JSON.parse(readFileSync(join(root, owner, "package.json"), "utf8"));
          if (typeof name !== "string" || !/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name)) throw new Error();
          workspaces.set(owner, name);
        } catch {
          return { full: `Workspace could not be resolved for ${path}.` } as const;
        }
      }
      if (owner === "packages/db") database = true;
    } else if (!/^(?:README\.md|docs\/.+\.md)$/.test(path)) {
      return { full: `Shared or unmapped path changed: ${path}.` } as const;
    }
    if (lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile()) files.push(path);
  }
  return { files, workspaces: [...workspaces.values()].sort(), database } as const;
}
