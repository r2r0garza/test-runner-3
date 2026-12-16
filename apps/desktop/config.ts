export const defaultStates = ["Ready to Test", "Ready to Test/UAT"];
export const models = [
  ["", "sonnet", "opus", "haiku"],
  ["", "claude-sonnet-4.5", "gpt-5"],
  ["", "gpt-5-codex", "gpt-5.1-codex"],
];
export const defaults = {
  agent: 0,
  model: "",
  ado: 0,
  github: 0,
  scope: 1,
  limit: 2,
  minutes: 5,
  workspace: "~/Relay",
};
export type Preferences = typeof defaults;
export type Application = {
  id: string;
  team: string;
  name: string;
  dev: string;
  test: string;
  ado: string;
  owner: string;
  front: string;
  back: string;
  qa: string;
  defaultQA: string;
  tags: string[];
  states: string[];
  match: string;
  fields: string[][];
};
export function parseAdoUrl(value: string) {
  const input = value.trim();
  if (!input || !URL.canParse(input)) throw Error("Enter the Azure DevOps project URL copied from your browser.");
  const url = new URL(input);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw Error("Azure DevOps project URL must use HTTPS without credentials, query or fragment.");
  const segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  let organization = "";
  let project = "";
  if (url.hostname.toLowerCase() === "dev.azure.com" && segments.length >= 2) {
    [organization, project] = segments.length > 2 && segments[1].toLowerCase() === "defaultcollection" ? [segments[0], segments[2]] : [segments[0], segments[1]];
  } else if (url.hostname.toLowerCase().endsWith(".visualstudio.com") && segments.length >= 1) {
    organization = url.hostname.slice(0, -".visualstudio.com".length);
    project = segments.length > 1 && segments[0].toLowerCase() === "defaultcollection" ? segments[1] : segments[0];
  } else if (url.hostname.toLowerCase() === "dev.azure.com" && segments.length === 1) {
    throw Error("Include the project in the Azure DevOps URL, for example https://dev.azure.com/org/project.");
  } else {
    throw Error("Use https://dev.azure.com/{organization}/{project} or https://{organization}.visualstudio.com/{project}.");
  }
  if (!organization || !project || /^_/.test(project))
    throw Error("Use a project page URL, not an organization, repository, or settings URL.");
  return { organization, project };
}
export function adoUrl(a: Application) {
  const { organization, project } = parseAdoUrl(a.ado);
  const input = new URL(a.ado);
  const root = input.hostname.toLowerCase() === "dev.azure.com"
    ? `https://dev.azure.com/${encodeURIComponent(organization)}`
    : `https://${input.hostname.toLowerCase()}`;
  return `${root}/${encodeURIComponent(project)}`;
}
export const normalize = (s: string) => s.trim().toLowerCase();
export function parseTags(text: string) {
  return text.split(",").map(normalize).filter(Boolean);
}
function text(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && !value.includes("\0");
}
function url(value: string) {
  if (
    !/^https?:\/\/[^/\s\\?#]+(?:\/[^\s\\?#]*)?$/i.test(value) ||
    !URL.canParse(value)
  )
    return false;
  const u = new URL(value);
  return !u.username && !u.password;
}
export function application(input: unknown): Application {
  const a = input as Application;
  const {
    id,
    team,
    name,
    dev,
    test,
    ado,
    owner,
    front,
    back,
    qa,
    defaultQA,
    tags,
    states,
    match,
    fields,
  } = a;
  if (
    ![
      id,
      team,
      name,
      dev,
      test,
      ado,
      owner,
      front,
      back,
      qa,
      defaultQA,
    ].every(text) ||
    !/^[a-z0-9-]{1,64}$/.test(id) ||
    name.length > 32
  )
    throw Error("Complete all application details.");
  parseAdoUrl(ado);
  const repos = qa.split("\n").map((s) => s.trim());
  if (![dev, test, front, back, ...repos].every(url))
    throw Error(
      "Use full HTTP or HTTPS URLs without credentials, queries or fragments. Enter one QA repository per line.",
    );
  if (!repos.includes(defaultQA))
    throw Error("Choose a default QA repository.");
  if (
    !Array.isArray(states) ||
    states.length !== 2 ||
    !text(states[0]) ||
    !text(states[1]) ||
    normalize(states[0]) === normalize(states[1])
  )
    throw Error("Enter distinct Dev and Test states.");
  if (
    !Array.isArray(tags) ||
    !Array.from(tags).every(text) ||
    !["any", "all"].includes(match)
  )
    throw Error("Invalid tag filter.");
  if (
    !Array.isArray(fields) ||
    !Array.from(fields).every(
      (row) =>
        Array.isArray(row) && row.length === 2 && text(row[0]) && text(row[1]),
    )
  )
    throw Error("Enter both a field and a value, or remove the row.");
  return {
    id,
    team: team.trim(),
    name: name.trim(),
    dev,
    test,
    ado,
    owner: owner.trim(),
    front,
    back,
    qa: repos.join("\n"),
    defaultQA,
    tags: tags.map(normalize),
    states: states.map((s) => s.trim()),
    match,
    fields: fields.map(([k, v]) => [k.trim(), v.trim()]),
  };
}
export function preferences(input: unknown): Preferences {
  const { agent, model, ado, github, scope, limit, minutes, workspace } =
    input as Preferences;
  if (
    !Number.isInteger(agent) ||
    !models[agent]?.includes(model) ||
    ![ado, github, scope].every((n) => n === 0 || n === 1) ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 6 ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 60 ||
    !text(workspace) ||
    !/^(?:~?\/|[a-z]:[\\/])/i.test(workspace.trim())
  )
    throw Error(
      "Check your selections and enter an absolute workspace path or ~/folder.",
    );
  return {
    agent,
    model,
    ado,
    github,
    scope,
    limit,
    minutes,
    workspace: workspace.trim(),
  };
}
