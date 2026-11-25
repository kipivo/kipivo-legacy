import { spawnSync } from "node:child_process";

function git(cwd: string, ...args: string[]) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`git failed: ${result.stderr.trim()}`);
  return result.stdout;
}

export function workingTreeBase(cwd: string, ref?: string) {
  const commit = (value: string) =>
    git(cwd, "rev-parse", "--verify", "--end-of-options", `${value}^{commit}`).trim();
  const head = commit("HEAD");
  let target = head;
  if (ref !== undefined) target = commit(ref);
  else {
    for (const candidate of ["origin/HEAD", "@{upstream}"]) {
      try {
        target = commit(candidate);
        break;
      } catch {
        // Local-only repositories may not have either ref.
      }
    }
  }
  return git(cwd, "merge-base", "--", target, head).trim();
}

export function changedPaths(cwd: string, base: string, head?: string) {
  const diff = ["diff", "--name-only", "--no-renames", "--no-relative", "-z"];
  const split = (value: string) => value.split("\0").filter(Boolean);
  if (head !== undefined) return split(git(cwd, ...diff, base, head, "--"));
  return [
    ...new Set([
      ...split(git(cwd, ...diff, "--cached", base, "--")),
      ...split(git(cwd, ...diff, "--")),
      ...split(git(cwd, "ls-files", "--others", "--exclude-standard", "-z")),
    ]),
  ].sort();
}
