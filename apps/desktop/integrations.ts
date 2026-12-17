import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { parseAdoUrl, type Application, type Preferences } from "./config.ts";

const exec = promisify(execFile);
export type Ticket = {
  id: number;
  title: string;
  description: string;
  acceptanceCriteria: string;
  tags: string[];
  fields: Record<string, string>;
  environment: number;
  url: string;
  attachments: { name: string; url: string }[];
  pullRequests: { title: string; url: string; state: string; revision?: string; files?: { path: string; additions: number; deletions: number }[] }[];
};
export type ProviderOptions = { run?: (command: string, args: string[]) => Promise<string>; pageSize?: number };
export function redactSensitive(value: string) {
  return value
    .replace(/https?:\/\/[^\s"']+/gi, (url) => url.replace(/([?&](?:token|access_token|code|signature)=)[^&]+/gi, "$1[redacted]").replace(/(\/repos\/)[^/]+\/[^/]+/i, "$1[repository]"))
    .replace(/((?:password|passwd|client_secret|access_token|refresh_token|api[_-]?key|authorization|secret|token))(\s*[:=]\s*)[^\s<,;]+/gi, "$1$2[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, "Bearer [redacted]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[redacted]")
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, "[redacted]")
    .slice(0, 20_000);
}
export function providerError(command: string, error: unknown): never {
  const e = error as { code?: string; stderr?: string; message?: string };
  const raw = `${e.stderr ?? ""} ${e.message ?? ""}`.trim();
  const detail = raw.toLowerCase();
  if (detail.includes("401") || detail.includes("unauthorized") || detail.includes("login") || detail.includes("not logged in")) throw Error(`${command} sign-in expired. Sign in and retry.`);
  if (detail.includes("403") || detail.includes("forbidden")) throw Error(`${command} access denied. Check project or repository permissions.`);
  if (detail.includes("429") || detail.includes("rate limit")) throw Error(`${command} rate limited the request. Retry later.`);
  if (command === "az" && detail.includes("extension")) throw Error("Azure DevOps CLI extension is missing. Install the azure-devops extension.");
  if (e.code === "ENOENT") throw Error(`${command} is not installed or not available on PATH.`);
  const safe = redactSensitive(raw)
    .replace(/(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|(?:eyJ[A-Za-z0-9_-]{10,}\.){2}[A-Za-z0-9_-]+)/g, "[redacted]")
    .replace(/https?:\/\/[^\s"']+/gi, (url) => url.replace(/([?&](?:token|access_token|code|signature)=)[^&]+/gi, "$1[redacted]").replace(/(\/repos\/)[^/]+\/[^/]+/i, "$1[repository]"))
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .slice(0, 240);
  throw Error(`${command} request failed${safe ? `: ${safe}` : ". Check sign-in, connectivity and permissions."}`);
}
export const runDefault = async (command: string, args: string[]) => {
  try {
    const { stdout, stderr } = await exec(command, args, { timeout: 30_000, maxBuffer: 4_000_000 });
    return stdout.trim() ? stdout : stderr;
  } catch (error) {
    return providerError(command, error);
  }
};
function parse(text: string, step: string): any {
  try { return JSON.parse(text); } catch {}
  const firstObject = text.indexOf("{");
  const firstArray = text.indexOf("[");
  const start = firstObject < 0 ? firstArray : firstArray < 0 ? firstObject : Math.min(firstObject, firstArray);
  if (start >= 0) {
    try { return JSON.parse(text.slice(start)); } catch {}
  }
  const preview = text.trim().replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").slice(0, 180);
  throw Error(`${step} did not return JSON${preview ? ` (output begins: ${preview})` : " (output was empty)"}.`);
}
const norm = (value: unknown) => String(value ?? "").trim().toLowerCase();
function ticket(row: any, app: Application, ownerId?: string): Ticket | undefined {
  const fields = row.fields ?? {};
  const environment = app.states.findIndex((s) => norm(s) === norm(fields["System.State"]));
  if (environment < 0) return;
  const tags = String(fields["System.Tags"] ?? "").split(";").map((s) => s.trim()).filter(Boolean);
  const has = (tag: string) => tags.some((candidate) => norm(candidate) === norm(tag));
  if (app.tags.length && !(app.match === "all" ? app.tags.every(has) : app.tags.some(has))) return;
  if (!app.fields.every(([key, value]) => norm(fields[key]) === norm(value))) return;
  if (ownerId && norm(fields[app.owner]) !== norm(ownerId)) return;
  const id = Number(row.id);
  if (!Number.isSafeInteger(id)) return;
  const relations = row.relations ?? [];
  const attachments = relations.filter((r: any) => r.rel === "AttachedFile").map((r: any) => ({ name: String(r.attributes?.name ?? "Attachment").slice(0, 200), url: String(r.url ?? "") }));
  const pullRequests = relations.filter((r: any) => /github\.com\/.+\/pull\//i.test(String(r.url))).map((r: any) => ({ title: String(r.attributes?.name ?? "Linked pull request").slice(0, 200), url: String(r.url), state: "Unknown" }));
  return { id, title: redactSensitive(String(fields["System.Title"] ?? "")).slice(0, 500), description: redactSensitive(String(fields["System.Description"] ?? "")).slice(0, 20_000), acceptanceCriteria: redactSensitive(String(fields["Microsoft.VSTS.Common.AcceptanceCriteria"] ?? "")).slice(0, 10_000), tags: tags.map(redactSensitive), fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === "string" || typeof v === "number" ? redactSensitive(String(v)).slice(0, 2_000) : ""])), environment, url: String(row.url ?? ""), attachments: attachments.map((attachment: { name: string; url: string }) => ({ ...attachment, name: redactSensitive(attachment.name) })), pullRequests };
}
export function linkPullRequests(tickets: Ticket[], pullRequests: any[]): Ticket[] {
  return tickets.map((ticket) => {
    const linked = ticket.pullRequests.map((pr) => ({ ...pr, files: undefined as { path: string; additions: number; deletions: number }[] | undefined }));
    const urls = new Set(linked.map((pr) => pr.url));
    for (const pr of pullRequests) {
      const body = String(pr.body ?? "");
      const mentions = [...body.matchAll(/(?:\bAB#|\b#)(\d+)\b/gi)].some((match) => Number(match[1]) === ticket.id);
      if (typeof pr.url !== "string" || (!mentions && !urls.has(pr.url))) continue;
      const index = linked.findIndex(item => item.url === pr.url);
      linked[index < 0 ? linked.length : index] = {
        revision: pr.revision,
        title: String(pr.title ?? "Pull request").slice(0, 200),
        url: pr.url,
        state: String(pr.state ?? "Unknown"),
        files: Array.isArray(pr.files) ? pr.files.slice(0, 100).map((file: any) => ({ path: String(file.path ?? "").slice(0, 500), additions: Number(file.additions) || 0, deletions: Number(file.deletions) || 0 })) : [],
      };
    }
    return { ...ticket, pullRequests: linked.slice(0, 20) };
  });
}
function chunks<T>(xs: T[], size: number) { const result: T[][] = []; for (let i = 0; i < xs.length; i += size) result.push(xs.slice(i, i + size)); return result; }
export async function adoTickets(app: Application, prefs: Preferences, options: ProviderOptions = {}): Promise<Ticket[]> {
  if (prefs.ado !== 0) throw Error("ADO REST is unavailable until secure credential support is configured. Select Azure CLI.");
  const run = options.run ?? runDefault;
  const { organization, project } = parseAdoUrl(app.ado);
  const organizationUrl = new URL(app.ado);
  const baseOrganization = organizationUrl.hostname.toLowerCase() === "dev.azure.com"
    ? `https://dev.azure.com/${encodeURIComponent(organization)}`
    : `https://${organizationUrl.hostname.toLowerCase()}`;
  let ownerId: string | undefined;
  if (prefs.scope) {
    const account = parse(await run("az", ["account", "show", "--output", "json"]), "Azure CLI account lookup");
    const email = norm(account.user?.name);
    const users = parse(await run("az", ["devops", "user", "list", "--org", baseOrganization, "--output", "json"]), "Azure DevOps organization identity lookup");
    const matches = (users.members ?? users.value ?? []).filter((user: any) => email && norm(user.user?.email ?? user.email) === email);
    const ids = [...new Set(matches.map((user: any) => user.user?.id ?? user.id).filter(Boolean))];
    if (ids.length !== 1) throw Error("Could not uniquely map your signed-in Azure identity to this organization; assigned-only scope is unavailable.");
    ownerId = String(ids[0]);
  }
  const conditions = [`[System.TeamProject] = '${project.replace(/'/g, "''")}'`, `[System.State] IN (${app.states.map((s) => `'${s.replace(/'/g, "''")}'`).join(",")})`, "[System.State] <> 'Removed'"];
  app.fields.forEach(([key, value]) => conditions.push(`[${key}] = '${value.replace(/'/g, "''")}'`));
  if (ownerId) conditions.push(`[${app.owner}] = '${ownerId.replace(/'/g, "''")}'`);
  if (app.tags.length) conditions.push(`(${app.tags.map((tag) => `[System.Tags] CONTAINS '${tag.replace(/'/g, "''")}'`).join(app.match === "all" ? " AND " : " OR ")})`);
  const wiql = `SELECT [System.Id], [System.Title], [System.State], [System.ChangedDate], [Microsoft.VSTS.Common.StateChangeDate] FROM WorkItems WHERE ${conditions.join(" AND ")} ORDER BY [System.Id]`;
  const args = ["boards", "query", "--org", baseOrganization, "--project", project, "--wiql", wiql, "--output", "json"];
  const pageSize = options.pageSize ?? 200;
  const queryOutput = await run("az", args);
  if (!queryOutput.trim()) throw Error("Azure DevOps work-item query returned no output from either stdout or stderr.");
  const ids = parse(queryOutput, "Azure DevOps work-item query");
  if (!Array.isArray(ids)) throw Error("Azure DevOps returned an invalid work-item list.");
  const result: Ticket[] = [];
  const workItemIds = ids.map((r: any) => Number(r.id)).filter(Number.isSafeInteger);
  for (const group of chunks(workItemIds, Math.min(pageSize, 5))) {
    const rows = await Promise.all(group.map(async (id) => parse(
      await run("az", ["boards", "work-item", "show", "--org", baseOrganization, "--id", String(id), "--expand", "all", "--output", "json"]),
      `Azure DevOps work item #${id}`,
    )));
    for (const row of rows) {
      const t = ticket(row, app, ownerId);
      if (t) result.push(t);
    }
  }
  return result;
}
export async function githubPullRequests(repository: string, options: ProviderOptions = {}) {
  const run = options.run ?? runDefault;
  const pages = parse(await run("gh", ["api", "--paginate", "--slurp", `repos/${repository}/pulls?state=all&per_page=100`]), `GitHub pull request lookup for ${repository}`);
  if (!Array.isArray(pages) || !pages.every(Array.isArray)) throw Error(`GitHub pull request lookup for ${repository} returned an invalid paginated list.`);
  const prs = pages.flat();
  const result = [];
  for (const group of chunks(prs, 5)) {
    result.push(...await Promise.all(group.map(async (pr: any) => {
      const files = parse(await run("gh", ["api", "--paginate", "--slurp", `repos/${repository}/pulls/${pr.number}/files?per_page=100`]), `GitHub changed files for PR #${pr.number}`);
      return {
        number: pr.number,
        url: pr.html_url,
        revision: pr.head?.sha,
        state: pr.state === "closed" && pr.merged_at ? "MERGED" : String(pr.state ?? "UNKNOWN").toUpperCase(),
        title: redactSensitive(String(pr.title ?? "")).slice(0, 500),
        body: redactSensitive(String(pr.body ?? "")).slice(0, 20_000),
        files: (Array.isArray(files) ? files.flat() : []).slice(0, 100).map((file: any) => ({ path: redactSensitive(String(file.filename ?? "")).slice(0, 500), additions: Number(file.additions) || 0, deletions: Number(file.deletions) || 0 })),
      };
    })));
  }
  return result;
}
