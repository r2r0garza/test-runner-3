import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, indexedGit, type Workspace } from "./workspaces.ts";

export async function snapshot(
  work: Workspace,
  paths?: string[],
  source?: string,
) {
  const temp = mkdtempSync(join(tmpdir(), "relay-index-"));
  const run = (...args: string[]) =>
    indexedGit(work.directory, join(temp, "index"), ...args);
  try {
    const head = await git(
      work.directory,
      "rev-parse",
      "--verify",
      "--quiet",
      "HEAD",
    ).catch(() => "");
    if (head) await run("read-tree", paths ? work.base : head);
    if (paths && source)
      await run("restore", "--staged", "--source=" + source, "--", ...paths);
    else await run("add", "-A", "--", ".");
    const tree = await run("write-tree");
    if (paths) {
      const selected = (
        await run(
          "diff",
          "--name-only",
          "--no-renames",
          "-z",
          work.base,
          tree,
          "--",
        )
      )
        .split("\0")
        .filter(Boolean);
      if (JSON.stringify(selected) !== JSON.stringify(paths))
        throw Error("Select all related file and directory changes.");
    }
    return { head, tree };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
export async function changes(work: Workspace) {
  const { head, tree } = await snapshot(work);
  if (!head) throw Error("Missing checkout revision.");
  const diff = (...args: string[]) =>
    git(
      work.directory,
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      ...args,
      work.base,
      tree,
      "--",
    );
  const files = (await diff("--name-only", "-z")).split("\0").filter(Boolean);
  return { head, tree, files, diff: await diff("--full-index") };
}
