import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { delivery, type ReviewRequest } from "./delivery.ts";
import { git } from "./workspaces.ts";

test("only approved files reach a commit; lost PR and comment responses reconcile once", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "relay-delivery-"));
  const db = new DatabaseSync(":memory:");
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const local = (...args: string[]) => git(directory, ...args);
  const repo = "https://github.com/example/qa";
  await local("init", "-b", "main");
  await local("config", "user.email", "test@example.org");
  await local("config", "user.name", "test");
  await local("commit", "--allow-empty", "-m", "base");
  const base = await local("rev-parse", "HEAD");
  await local("remote", "add", "origin", repo);
  await local("update-ref", "refs/remotes/origin/main", base);
  await local("remote", "set-head", "origin", "main");
  const work = {
    directory,
    base,
    repo,
    branch: "relay/test",
    sources: [],
    artifacts: "",
  };
  const edit = (text: string) =>
    writeFileSync(join(directory, "new.spec.ts"), text);
  edit("first");
  writeFileSync(join(directory, "excluded"), "keep");
  await local("add", "excluded");
  let creates = 0,
    posts = 0,
    pushes = 0,
    commit = "";
  const request = (input: ReviewRequest) =>
    delivery(
      db,
      async (cmd, args) => {
        if (cmd === "gh") {
          if (args.includes("create")) {
            creates++;
            throw Error("PR timeout");
          }
          return JSON.stringify(
            creates ? [{ number: 12, headRefOid: commit }] : [],
          );
        }
        if (args.includes("post")) {
          posts++;
          throw Error("ADO timeout");
        }
        return JSON.stringify({
          comments: [{ id: 9, text: `Relay ${commit}` }],
        });
      },
      async (_, ...args) => {
        pushes++;
        commit = args.at(-1)!.split(":")[0];
        return "";
      },
    ).request(
      work,
      "https://dev.azure.com/org/project",
      42,
      "",
      [],
      input,
      async () => {},
    );
  const view = await request({ op: "review" });
  assert.match(view.diff, /\+first/);
  const approval = {
    op: "publish" as const,
    approval: view.approval,
    files: ["new.spec.ts"],
  };
  await assert.rejects(request({ ...approval, approval: "" }));
  await request({ op: "cancel" });
  edit("changed");
  await assert.rejects(request(approval), /changed/);
  assert.equal(pushes, 0);
  edit("first");
  await assert.rejects(request(approval), /PR timeout/);
  assert.equal(await local("ls-tree", "--name-only", commit), "new.spec.ts");
  assert.equal(await local("diff", "--cached", "--name-only"), "excluded");
  await assert.rejects(request(approval), /ADO timeout/);
  assert.equal((await request(approval)).progress.comment, 9);
  await request(approval);
  assert.deepEqual([pushes, creates, posts], [1, 1, 1]);
});
