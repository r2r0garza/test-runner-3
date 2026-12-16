import { test } from "node:test";
import assert from "node:assert/strict";
import { adoTickets, githubPullRequests, linkPullRequests, providerError, type Ticket } from "./integrations.ts";
import { defaults, type Application } from "./config.ts";
const app: Application = {
  id: "shop", team: "Team", name: "Shop", dev: "https://dev.example.com", test: "https://test.example.com",
  ado: "https://dev.azure.com/org/Shop", owner: "Custom.QAOwner", front: "https://github.com/org/web", back: "https://github.com/org/api",
  qa: "https://github.com/org/qa", defaultQA: "https://github.com/org/qa", tags: ["storefront"], states: ["Ready", "UAT"], match: "all", fields: [["Platform", "Web"]],
};
test("owner identity mismatch and missing configured fields fail closed", async () => {
  const rules = { ...app, fields: [["Platform", "Web"]] };
  const run = async (_command: string, args: string[]) => {
    if (args[0] === "account") return JSON.stringify({ user: { name: "person@example.com" } });
    if (args[0] === "devops") return JSON.stringify({ members: [{ user: { id: "different-user", email: "person@example.com" } }] });
    if (args[0] === "boards" && args[1] === "query") return JSON.stringify([{ id: 1 }, { id: 2 }]);
    const id = args[args.indexOf("--id") + 1];
    return JSON.stringify({ id, fields: { "System.State": "Ready", "System.Title": "Ticket", "System.Tags": "storefront", "Custom.QAOwner": id === "1" ? "other-user" : "different-user" } });
  };
  assert.deepEqual(await adoTickets(rules, { ...defaults, scope: 1 }, { run }), []);
});
test("similar tag tokens are not treated as exact matches", async () => {
  const noMatches = { ...app, tags: ["qa"] };
  const run = async (_command: string, args: string[]) => args[0] === "boards" && args[1] === "query"
    ? JSON.stringify([{ id: 1 }])
    : JSON.stringify({ id: 1, fields: { "System.State": "Ready", "System.Title": "Ticket", "System.Tags": "qa-ready; my-qa", Platform: "Web" } });
  assert.deepEqual(await adoTickets(noMatches, { ...defaults, scope: 0 }, { run }), []);
});
test("ADO results obey configured match rules and use current CLI identity mapping", async () => {
  const calls: string[][] = [];
  const run = async (_command: string, args: string[]) => {
    calls.push(args);
    if (args[0] === "account") return JSON.stringify({ user: { name: "person@example.com" } });
    if (args[0] === "devops") return JSON.stringify({ members: [{ user: { id: "user", email: "person@example.com" } }] });
    if (args[0] === "boards" && args[1] === "query") return JSON.stringify([{ id: 1 }, { id: 2 }]);
    if (args[0] === "boards" && args[1] === "work-item") {
      const id = args[args.indexOf("--id") + 1];
      return JSON.stringify({ id, fields: { "System.State": "Ready", "System.Title": "Ticket", "System.Tags": "storefront; storefront-app", "Custom.QAOwner": "user", Platform: id === "1" ? "Web" : "Mobile" }, relations: [] });
    }
    return "[]";
  };
  const result = await adoTickets(app, { ...defaults, scope: 1 }, { run });
  assert.deepEqual(result.map((t) => t.id), [1]);
  const query = calls.find((args) => args[0] === "boards" && args[1] === "query")!;
  assert.ok(query.includes("--org") && query.includes("https://dev.azure.com/org") && query.includes("--project") && query.includes("Shop"));
  const show = calls.find((args) => args[0] === "boards" && args[1] === "work-item")!;
  assert.ok(show.includes("--org") && show.includes("--id") && show.includes("--expand") && show.includes("all"));
  assert.ok(!show.includes("--project"));
  assert.equal(show[show.indexOf("--id") + 1], "1");
});
test("expired login and rate-limit CLI failures are actionable", () => {
  assert.throws(() => providerError("az", { code: 1, stderr: "ERROR: 401 unauthorized" }), /sign-in expired/);
  assert.throws(() => providerError("gh", { code: 1, stderr: "API rate limit exceeded" }), /rate limited/);
});
test("ticket descriptions and criteria redact sensitive values before returning", async () => {
  const run = async (_command: string, args: string[]) => args[0] === "boards" && args[1] === "query"
    ? JSON.stringify([{ id: 1 }])
    : JSON.stringify({ id: 1, fields: { "System.State": "Ready", "System.Title": "Ticket", "System.Tags": "storefront", Platform: "Web", "System.Description": "Account password=hunter2 Bearer abc.def_ghi", "Microsoft.VSTS.Common.AcceptanceCriteria": "Use token=topsecret" } });
  const [result] = await adoTickets(app, { ...defaults, scope: 0 }, { run });
  assert.ok(!result.description.includes("hunter2"));
  assert.ok(!result.description.includes("abc.def_ghi"));
  assert.ok(!result.acceptanceCriteria.includes("topsecret"));
});
test("redaction strips bearer auth, CLI tokens and secret URL parameters", () => {
  for (const sensitive of ["ghp_abcdefghijklmnopqrstuvwxyz123456", "github_pat_abcdefghijklmnopqrstuvwxyz123456", "?access_token=topsecret", "password=hunter2"]) {
    assert.throws(() => providerError("gh", { code: 2, stderr: `Request failed ${sensitive}` }), (error: Error) => !error.message.includes(sensitive));
  }
});
test("explicit ADO work-item references link PRs and ignore title-only matches", () => {
  const ticket: Ticket = { id: 18, title: "Long title", description: "", acceptanceCriteria: "", tags: [], fields: {}, environment: 0, url: "", attachments: [], pullRequests: [] };
  const linked = linkPullRequests([ticket], [
    { title: "Fix #18", url: "https://github.com/org/web/pull/1", state: "MERGED", body: "Implements AB#18", files: [{ path: "src/a.ts", additions: 2, deletions: 1 }] },
    { title: "Work on #18", url: "https://github.com/org/web/pull/2", state: "OPEN", body: "No issue reference", files: [] },
  ]);
  assert.deepEqual(linked[0].pullRequests.map((pr) => pr.url), ["https://github.com/org/web/pull/1"]);
  assert.deepEqual(linked[0].pullRequests[0].files, [{ path: "src/a.ts", additions: 2, deletions: 1 }]);
});
test("ADO retrieval crosses 200-item ID batches without dropping results", async () => {
  const ids = Array.from({ length: 201 }, (_, index) => index + 1);
  let detailCalls = 0;
  const run = async (_command: string, args: string[]) => {
    if (args[0] === "boards" && args[1] === "query") return JSON.stringify(ids.map((id) => ({ id })));
    if (args[0] === "boards" && args[1] === "work-item") {
      detailCalls++;
      const id = args[args.indexOf("--id") + 1];
      return JSON.stringify({ id, fields: { "System.State": "Ready", "System.Title": `Ticket ${id}`, "System.Tags": "storefront", Platform: "Web" }, relations: [] });
    }
    return "[]";
  };
  const result = await adoTickets(app, { ...defaults, scope: 0 }, { run });
  assert.equal(result.length, 201);
  assert.equal(detailCalls, 201);
});
test("ADO detail retrieval uses one supported ID per CLI call with bounded concurrency", async () => {
  const ids = Array.from({ length: 5 }, (_, index) => index + 1);
  const calls: string[][] = [];
  const run = async (_command: string, args: string[]) => {
    calls.push(args);
    if (args[0] === "boards" && args[1] === "query") return JSON.stringify(ids.map((id) => ({ id })));
    if (args[0] === "boards" && args[1] === "work-item") {
      const id = args[args.indexOf("--id") + 1];
      assert.ok(/^\d+$/.test(id));
      return JSON.stringify({ id, fields: { "System.State": "Ready", "System.Title": `Ticket ${id}`, "System.Tags": "storefront", Platform: "Web" }, relations: [] });
    }
    return "[]";
  };
  const result = await adoTickets(app, { ...defaults, scope: 0 }, { run, pageSize: 2 });
  assert.equal(result.length, 5);
  assert.deepEqual(calls.filter((args) => args[1] === "work-item").map((args) => args[args.indexOf("--id") + 1]), ["1", "2", "3", "4", "5"]);
});
test("GitHub CLI paginates PR and changed-file requests with CLI authentication", async () => {
  const calls: string[][] = [];
  const run = async (_command: string, args: string[]) => {
    calls.push(args);
    if (args[1] === "--paginate" && args[args.length - 1].includes("/pulls?"))
      return JSON.stringify([[{ number: 7, head: { sha: "a".repeat(40) }, html_url: "https://github.com/org/repo/pull/7", title: "Linked PR", body: "AB#7", state: "open" }], [{ number: 8, html_url: "https://github.com/org/repo/pull/8", title: "Another PR", body: "", state: "closed", merged_at: "2026-01-01" }]]);
    if (args[1] === "--paginate" && args[args.length - 1].includes("/pulls/7/files")) return JSON.stringify([[{ filename: "src/a.ts", additions: 2, deletions: 1 }]]);
    if (args[1] === "--paginate" && args[args.length - 1].includes("/pulls/8/files")) return JSON.stringify([[]]);
    throw Error("Unexpected GitHub CLI call");
  };
  const result = await githubPullRequests("org/repo", { run });
  assert.equal(result.length, 2);
  assert.equal(result[1].state, "MERGED");
  assert.equal(result[0].revision, "a".repeat(40));
  assert.equal(result[0].files[0].path, "src/a.ts");
  assert.equal(calls.length, 3);
  assert.ok(calls.every((args) => args.includes("--paginate") && args.includes("--slurp")));
});

test("GitHub CLI pagination combines all PR pages and requests each PR's files", async () => {
  const calls: string[][] = [];
  const prs = Array.from({ length: 6 }, (_, index) => ({ number: index + 1, html_url: `https://github.com/org/repo/pull/${index + 1}`, title: `PR ${index + 1}`, body: `AB#${index + 1}`, state: "open" }));
  const run = async (_command: string, args: string[]) => {
    calls.push(args);
    const endpoint = args.at(-1) ?? "";
    if (endpoint.includes("/pulls?")) return JSON.stringify([prs.slice(0, 3), prs.slice(3)]);
    const id = Number(endpoint.match(/pulls\/(\d+)\/files/)?.[1]);
    return JSON.stringify([[{ filename: `src/${id}.ts`, additions: 1, deletions: 0 }]]);
  };
  const result = await githubPullRequests("org/repo", { run });
  assert.equal(result.length, 6);
  assert.equal(result[5].files[0].path, "src/6.ts");
  assert.ok(calls.every((args) => args.includes("--paginate") && args.includes("--slurp")));
});
test("Azure query parser accepts leading CLI warning text and diagnoses non-JSON output", async () => {
  const responses = ['WARNING: harmless startup notice\n[{"id":1}]', "ERROR: Project Larkspur was not found"];
  let queryCount = 0;
  const run = async (_command: string, args: string[]) => {
    if (args[0] === "account") return JSON.stringify({ user: { name: "person@example.com" } });
    if (args[0] === "devops") return JSON.stringify({ members: [{ user: { id: "user", email: "person@example.com" } }] });
    if (args[0] === "boards" && args[1] === "query") {
      queryCount++;
      return responses.shift()!;
    }
    if (args[0] === "boards" && args[1] === "work-item") return JSON.stringify({ id: 1, fields: {} });
    return "[]";
  };
  const tolerant = await adoTickets(app, { ...defaults, scope: 1 }, { run });
  assert.deepEqual(tolerant.map((ticket) => ticket.id), []);
  await assert.rejects(adoTickets(app, { ...defaults, scope: 1 }, { run }), /Azure DevOps work-item query did not return JSON.*Project Larkspur was not found/);
  assert.equal(queryCount, 2);
});
test("CLI failures preserve a bounded safe reason and redact token values", () => {
  assert.throws(() => providerError("az", { code: 2, stderr: "Project not found; token=abc123" }), /Project not found; token=\[redacted\]/);
  assert.throws(() => providerError("az", { code: 2, stderr: "ERROR: no permissions " + "x".repeat(500) }), (error: Error) => error.message.length < 300);
});
test("empty Azure work-item query output is distinguished from invalid JSON", async () => {
  const run = async (_command: string, args: string[]) => {
    if (args[0] === "account") return JSON.stringify({ user: { name: "person@example.com" } });
    if (args[0] === "devops") return JSON.stringify({ members: [{ user: { id: "user", email: "person@example.com" } }] });
    return "";
  };
  await assert.rejects(adoTickets(app, { ...defaults, scope: 1 }, { run }), /returned no output from either stdout or stderr/);
});
test("assigned scope fails closed when the CLI user cannot be mapped uniquely", async () => {
  const run = async (_command: string, args: string[]) => args[0] === "account" ? JSON.stringify({ user: { name: "person@example.com" } }) : JSON.stringify({ members: [] });
  await assert.rejects(adoTickets(app, { ...defaults, scope: 1 }, { run }), /Could not uniquely map/);
});
test("REST selection is blocked rather than using unauthenticated requests", async () => {
  await assert.rejects(adoTickets(app, { ...defaults, ado: 1 }), /REST is unavailable/);
});
