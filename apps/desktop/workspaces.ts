import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { parseAdoUrl, type Application } from "./config.ts";
import type { Ticket } from "./integrations.ts";

export type Workspace = {
  repo: string;
  branch: string;
  directory: string;
  base: string;
  artifacts: string;
  sources: { repo: string; revision: string; directory: string }[];
};
const hash = (s: string) =>
  createHash("sha256").update(s).digest("hex").slice(0, 20);
export function jobId(app: Application, ticket: Ticket) {
  const readiness =
    ticket.fields["Microsoft.VSTS.Common.StateChangeDate"] ||
    ticket.fields["System.StateChangeDate"];
  return `${app.id}-${ticket.id}-${hash(JSON.stringify([parseAdoUrl(app.ado), ticket.environment, ticket.fields["System.State"], readiness]))}`;
}
const exec = promisify(execFile);
export function git(cwd: string, ...args: string[]) { return indexedGit(cwd, undefined, ...args); }
export async function indexedGit(cwd: string, index:string|undefined, ...args: string[]) {
  try {
    const { stdout } = await exec(
      "git",
      [
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.symlinks=false",
        "-c",
        "submodule.recurse=false",
        ...args,
      ],
      {
        cwd,
        timeout: 180_000,
        env: {
          GIT_INDEX_FILE:index,
          GIT_LITERAL_PATHSPECS:'1',
          HOME: process.env.HOME,
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          GIT_TERMINAL_PROMPT: "0",
          GIT_ALLOW_PROTOCOL: "https:file",
        },
      },
    );
    return stdout.trimEnd();
  } catch {
    throw Error(
      `Git ${args[0]} failed. Check Git access, connectivity and workspace conflicts in ${cwd}. Existing work was not reset.`,
    );
  }
}
export async function unpublishedSpecs(work: Workspace) {
  if (!work.base) return [];
  const status = await git(work.directory, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all');
  return status.split('\0').filter(row => !row.slice(0,2).includes('D')).map(row => row.slice(3)).filter(path =>
    !path.split('/').includes('node_modules') && /\.(spec|test)\.[cm]?[jt]sx?$/i.test(path),
  );
}
const queues = new Map<string, Promise<unknown>>();
async function locked<T>(key: string, run: () => Promise<T>) {
  const next = (queues.get(key) ?? Promise.resolve()).then(run, run);
  queues.set(key, next);
  try {
    return await next;
  } finally {
    if (queues.get(key) === next) queues.delete(key);
  }
}
async function verifyClone(path: string, repo: string) {
  if (
    (await realpath(path)) !== path ||
    (await realpath(join(path, ".git"))) !== join(path, ".git") ||
    (await git(path, "rev-parse", "--show-toplevel")) !== path ||
    (await git(path, "config", "--get", "remote.origin.url")) !== repo
  )
    throw Error(
      `Managed repository mismatch at ${path}. Review before continuing.`,
    );
}
async function withClone<T>(
  root: string,
  repo: string,
  run: (clone: string) => Promise<T>,
) {
  const clone = join(root, `clone-${hash(repo)}`);
  return locked(clone, async () => {
    const existing = await lstat(clone).catch((err) => {
      if (err.code !== "ENOENT") throw err;
    });
    if (!existing)
      await git(
        root,
        "clone",
        "--no-checkout",
        "--no-local",
        "--",
        repo,
        clone,
      );
    await verifyClone(clone, repo);
    return run(clone);
  });
}
async function readOnly(path: string) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    if (entry.isDirectory()) await readOnly(child);
    else if (entry.isFile()) await chmod(child, 0o444);
    else throw Error("Unexpected snapshot entry");
  }
  await chmod(path, 0o555);
}
async function verify(work: Workspace, clone: string) {
  const dir = work.directory;
  if (
    (await realpath(dir)) !== dir ||
    (await git(dir, "rev-parse", "--show-toplevel")) !== dir ||
    (await git(
      dir,
      "rev-parse",
      "--path-format=absolute",
      "--git-common-dir",
    )) !== join(clone, ".git") ||
    (await git(dir, "symbolic-ref", "HEAD")) !== `refs/heads/${work.branch}` ||
    !(await git(clone, "worktree", "list", "--porcelain", "-z")).includes(
      `worktree ${dir}\0`,
    )
  )
    throw Error(
      `Workspace mismatch. Review ${dir} and branch ${work.branch} before resuming.`,
    );
  for (const path of [
    work.artifacts,
    ...work.sources.map((s) => s.directory),
  ]) {
    if ((await realpath(path)) !== path || !(await lstat(path)).isDirectory())
      throw Error(`Unexpected workspace directory: ${path}`);
  }
  await git(dir, "merge-base", "--is-ancestor", work.base, "HEAD");
  return work;
}
export function workspaces(db: DatabaseSync) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, ownership TEXT NOT NULL)",
  );
  function lookup(id: string): Workspace | undefined {
    const row = db
      .prepare("SELECT ownership FROM workspaces WHERE id=?")
      .get(id);
    return row && JSON.parse(String(row.ownership));
  }
  async function prepare(
    folder: string,
    app: Application,
    ticket: Ticket,
    override?: string,
    id = jobId(app, ticket),
  ) {
    if (
      !ticket.fields["Microsoft.VSTS.Common.StateChangeDate"] &&
      !ticket.fields["System.StateChangeDate"]
    )
      throw Error(
        "Missing readiness date. Refresh the Azure DevOps work item before starting.",
      );
    const path = folder.startsWith("~/")
      ? join(homedir(), folder.slice(2))
      : folder;
    if (!isAbsolute(path)) throw Error("Select an absolute workspace root.");
    await mkdir(path, { recursive: true, mode: 0o700 });
    const root = join(await realpath(path), ".relay");
    await mkdir(root, { recursive: true, mode: 0o700 });
    if ((await realpath(root)) !== root)
      throw Error("Unexpected workspace link.");
    return locked(id, async () => {
      const saved = lookup(id);
      const repo = override ?? saved?.repo ?? app.defaultQA;
      if (!app.qa.split("\n").includes(repo))
        throw Error("Select a configured QA repository.");
      const branch = `relay/${id}`;
      if (saved) {
        if (
          saved.repo !== repo ||
          saved.branch !== branch ||
          resolve(saved.directory, "../..") !== root
        )
          throw Error(
            "Restore the recorded workspace root and QA repository before resuming.",
          );
        const clone = join(root, `clone-${hash(repo)}`);
        await verifyClone(clone, repo);
        return verify(saved, clone);
      }
      const job = await mkdtemp(join(root, `${id}-`));
      const directory = join(job, "qa"),
        artifacts = join(job, "artifacts");
      await mkdir(artifacts);
      await writeFile(
        join(job, "ticket.json"),
        JSON.stringify(ticket, null, 2),
        { flag: "wx", mode: 0o600 },
      );
      const sources: Workspace["sources"] = [];
      for (const pr of ticket.pullRequests) {
        const source = [app.front, app.back].find((r) =>
          pr.url.toLowerCase().startsWith(`${r.toLowerCase()}/pull/`),
        );
        if (!source) continue;
        const revision = pr.revision;
        if (!revision || !/^[a-f0-9]{40}$/.test(revision))
          throw Error(
            `Missing PR revision for ${source}. Refresh before starting.`,
          );
        const snapshot = join(job, `source-${sources.length}`);
        await withClone(root, source, async (clone) => {
          await git(clone, "fetch", "--no-tags", "origin", revision);
          await mkdir(snapshot);
          await git(
            clone,
            "--work-tree=" + snapshot,
            "restore",
            "--source=" + revision,
            "--worktree",
            "--",
            ".",
          );
          await readOnly(snapshot);
        });
        sources.push({ repo: source, revision, directory: snapshot });
      }
      return withClone(root, repo, async (clone) => {
        await git(clone, "fetch", "--no-tags", "origin", "HEAD");
        const base = await git(
          clone,
          "rev-parse",
          "--verify",
          "FETCH_HEAD^{commit}",
        );
        if (
          await git(
            clone,
            "ls-remote",
            "--heads",
            "origin",
            `refs/heads/${branch}`,
          )
        )
          throw Error(
            `Remote branch ${branch} already exists. Review it before starting.`,
          );
        await git(clone, "worktree", "add", "-b", branch, directory, base);
        const work = await verify(
          { repo, branch, directory, base, artifacts, sources },
          clone,
        );
        db.prepare("INSERT INTO workspaces VALUES (?,?)").run(
          id,
          JSON.stringify(work),
        );
        return work;
      });
    });
  }
  return { lookup, prepare };
}
