import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { parseAdoUrl } from "./config.ts";
import { runDefault } from "./integrations.ts";
import { changes, snapshot } from "./review.ts";
import { git, type Workspace } from "./workspaces.ts";
import type { Evidence } from "./runtime.ts";

export type ReviewRequest =
  | { op: "review" | "cancel" }
  | { op: "publish"; approval: string; files: string[] };
type Progress = {
  files: string[];
  commit?: string;
  pushed?: boolean;
  pr?: number;
  comment?: number;
  pending?: "pr" | "comment";
};
export type Review = Awaited<
  ReturnType<ReturnType<typeof delivery>["request"]>
>;
export function delivery(db: DatabaseSync, run = runDefault, push = git) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS deliveries(destination TEXT PRIMARY KEY, progress TEXT)",
  );
  const active = new Set<string>();
  async function request(
    work: Workspace,
    ado: string,
    ticket: number,
    criteria: string,
    runs: Evidence[],
    input: ReviewRequest,
    verify: () => Promise<void>,
  ) {
    const { directory, repo, branch, base } = work;
    if (active.has(directory)) throw Error("Delivery in progress.");
    active.add(directory);
    try {
      const target = (
        await git(
          directory,
          "symbolic-ref",
          "--short",
          "refs/remotes/origin/HEAD",
        )
      ).replace(/^origin\//, "");
      const destination = JSON.stringify([
        repo,
        branch,
        base,
        target,
        ado,
        ticket,
      ]);
      const row = db
        .prepare("SELECT progress FROM deliveries WHERE destination=?")
        .get(destination);
      const progress: Progress = row
        ? JSON.parse(String(row.progress))
        : { files: [] };
      const save = () =>
        db
          .prepare("INSERT OR REPLACE INTO deliveries VALUES(?,?)")
          .run(destination, JSON.stringify(progress));
      const draft = await changes(work);
      const approval = createHash("sha256")
        .update(JSON.stringify([destination, draft.head, draft.tree, criteria]))
        .digest("hex");
      const view = {
        ...draft,
        approval,
        ado,
        ticket,
        repo,
        branch,
        target,
        criteria,
        runs,
        progress,
      };
      if (input.op === "review" || input.op === "cancel") return view;
      if (
        input.op !== "publish" ||
        input.approval !== approval ||
        !Array.isArray(input.files) ||
        !input.files.length ||
        input.files.some((f) => !draft.files.includes(f))
      )
        throw Error(
          "Changes or destination changed. Refresh and approve again.",
        );
      const files = draft.files.filter((f) => input.files.includes(f));
      const slug = repo.match(
        /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+?)(?:\.git)?$/i,
      )?.[1];
      if (!slug) throw Error("Delivery requires a GitHub HTTPS repository.");
      const check = async () => {
        await verify();
        const current = await snapshot(work);
        if (
          current.tree !== draft.tree ||
          current.head !== draft.head ||
          (await git(
            directory,
            "symbolic-ref",
            "--short",
            "refs/remotes/origin/HEAD",
          )) !== `origin/${target}` ||
          (await git(
            directory,
            "remote",
            "get-url",
            "--push",
            "--all",
            "origin",
          )) !== repo
        )
          throw Error("Checkout changed. Refresh and approve again.");
      };
      await check();
      const tree = (await snapshot(work, files, draft.tree)).tree;
      const title = `QA tests for AB#${ticket}`;
      if (!progress.commit) {
        progress.files = files;
        progress.commit = await git(
          directory,
          "commit-tree",
          tree,
          "-p",
          base,
          "-m",
          title,
        );
        save();
      } else if (
        (await git(directory, "rev-parse", progress.commit + "^{tree}")) !==
        tree
      )
        throw Error(
          "A different delivery is already recorded. Restore the approved selection to retry.",
        );
      const commit = progress.commit;
      if (!progress.pushed) {
        await check();
        await push(
          directory,
          "-c",
          "push.followTags=false",
          "push",
          repo,
          `${commit}:refs/heads/${branch}`,
        );
        progress.pushed = true;
        save();
      }
      const gh = (...args: string[]) =>
        run("gh", ["pr", ...args, "--repo", `github.com/${slug}`]);
      if (!progress.pr) {
        const find = async () => {
          const prs = JSON.parse(
            await gh(
              "list",
              "--state",
              "all",
              "--head",
              branch,
              "--base",
              target,
              "--json",
              "number,headRefOid,isCrossRepository",
            ),
          );
          if (!Array.isArray(prs)) throw Error("Cannot verify PRs.");
          return prs.find(
            (p) => !p.isCrossRepository && p.headRefOid === commit,
          )?.number;
        };
        let number = await find();
        if (!number && !progress.pending) {
          await check();
          progress.pending = "pr";
          save();
          await gh(
            "create",
            "--draft",
            "--base",
            target,
            "--head",
            branch,
            "--title",
            title,
            "--body",
            title,
          );
          number = await find();
        }
        if (!Number.isSafeInteger(number))
          throw Error(
            "PR creation unconfirmed. Retry to reconcile without creating a duplicate.",
          );
        progress.pr = number;
        delete progress.pending;
        save();
      }
      if (!progress.comment) {
        const { organization, project } = parseAdoUrl(ado);
        const url = `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(project)}/_apis/wit/workItems/${ticket}/comments?api-version=7.1-preview.4`;
        const az = async (method: string, ...args: string[]) =>
          JSON.parse(
            await run("az", [
              "rest",
              "--resource",
              "499b84ac-1321-427f-aa17-267ca6975798",
              "--method",
              method,
              "--url",
              url,
              "--output",
              "json",
              ...args,
            ]),
          );
        const text = `QA draft: https://github.com/${slug}/pull/${progress.pr} (Relay ${commit})`;
        let id;
        if (progress.pending === "comment")
          id = (await az("get")).comments.find((c: { text: string }) =>
            c.text.includes(`Relay ${commit}`),
          )?.id;
        else {
          await check();
          progress.pending = "comment";
          save();
          id = (
            await az(
              "post",
              "--headers",
              "Content-Type=application/json",
              "--body",
              JSON.stringify({ text }),
            )
          ).id;
        }
        if (!Number.isSafeInteger(id))
          throw Error(
            "ADO comment unconfirmed. Retry to reconcile without posting again.",
          );
        progress.comment = id;
        delete progress.pending;
        save();
      }
      return view;
    } finally {
      active.delete(directory);
    }
  }
  return { request, busy: (dir: string) => active.has(dir) };
}
