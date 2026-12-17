import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { Ticket } from "./integrations.ts";
import { apps } from "./renderer/demo.ts";
import { jobId, workspaces } from "./workspaces.ts";

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.com",
      "-c",
      "commit.gpgSign=false",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  ).trim();
}
const ticket: Ticket = {
  id: 1,
  title: "One",
  fields: { "Microsoft.VSTS.Common.StateChangeDate": "2026-01-01" },
  description: "",
  acceptanceCriteria: "",
  tags: [],
  environment: 0,
  url: "",
  attachments: [],
  pullRequests: [],
};
test("parallel jobs share one clone, preserve dirty work on reopen and fail closed on conflicts", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "relay test-"));
  const qa = mkdtempSync(join(root, "origin-"));
  const app = { ...apps[0], qa, defaultQA: qa };
  const path = join(root, "db");
  let db = new DatabaseSync(path);
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true });
  });
  git(qa, "init", "-q");
  const file = (dir: string) => join(dir, "example");
  const read = (dir: string) => readFileSync(file(dir), "utf8");
  writeFileSync(file(qa), "original");
  git(qa, "add", ".");
  git(qa, "commit", "-qm", "initial");
  const revision = git(qa, "rev-parse", "HEAD");
  writeFileSync(file(qa), "engineer");
  const store = workspaces(db);
  const [a, b] = await Promise.all([
    store.prepare(root, app, ticket),
    store.prepare(root, app, { ...ticket, id: 2 }),
  ]);
  assert.notEqual(a.branch, b.branch);
  assert.equal(a.base, revision);
  assert.equal(
    readdirSync(join(root, ".relay")).filter((x) => x.startsWith("clone-"))
      .length,
    1,
  );
  writeFileSync(file(a.directory), "dirty");
  assert.equal(read(b.directory), "original");
  assert.equal(read(qa), "engineer");
  db.close();
  db = new DatabaseSync(path);
  const { prepare, lookup } = workspaces(db);
  assert.deepEqual(await prepare(root, app, ticket), a);
  const attemptId = `${jobId(app, ticket)}-dev-fixture`;
  const fresh = await prepare(root, app, ticket, undefined, attemptId);
  assert.equal(fresh.branch, `relay/${attemptId}`);
  assert.notEqual(fresh.directory, a.directory);
  assert.equal(read(fresh.directory), "original");
  assert.equal(read(a.directory), "dirty");
  assert.deepEqual(lookup(jobId(app, ticket)), a);
  assert.deepEqual(await prepare(root, app, ticket, undefined, attemptId), fresh);
  const next = {
    ...ticket,
    fields: { "Microsoft.VSTS.Common.StateChangeDate": "2026-02-01" },
  };
  git(a.directory, "branch", `relay/${jobId(app, next)}`);
  await assert.rejects(prepare(root, app, next), /worktree/);
  renameSync(qa, qa + "-offline");
  await assert.rejects(prepare(root, app, { ...ticket, id: 3 }), /fetch/);
  assert.deepEqual(await prepare(root, app, ticket), a);
  git(a.directory, "switch", "-qc", "unexpected");
  await assert.rejects(prepare(root, app, ticket), /mismatch/);
  assert.equal(read(a.directory), "dirty");
  assert.equal(read(b.directory), "original");
  renameSync(qa + "-offline", qa);
  git(qa, "commit", "-qam", "new base");
  const source = await prepare(
    root,
    { ...app, front: qa, qa: `${qa}\nother`, defaultQA: "other" },
    {
      ...ticket,
      id: 4,
      pullRequests: [
        { url: `${qa}/pull/1`, title: "PR", state: "OPEN", revision },
      ],
    },
    qa,
  );
  const snapshot = source.sources[0].directory;
  try {
    assert.equal(read(snapshot), "original");
    assert.equal(read(source.directory), "engineer");
    assert.equal(statSync(file(snapshot)).mode & 0o222, 0);
    assert.equal(statSync(snapshot).mode & 0o222, 0);
    assert.equal(git(source.directory, "status", "--porcelain"), "");
  } finally {
    chmodSync(snapshot, 0o700);
  }
});
