import { useState, useEffect } from "react";
import {
  application,
  preferences,
  defaultStates,
  models,
  parseTags,
  type Preferences,
} from "../config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Choice } from "./shared";
import {
  apps,
  envs,
  tickets,
  qualifies,
  agents,
  providers,
  type Application,
  type Ticket,
} from "./demo";
export function Configure({
  app,
  save,
}: {
  app?: Application;
  save: (a: Application) => Promise<void>;
}) {
  const [fields, setFields] = useState(app?.fields || []),
    [match, setMatch] = useState(Number(app?.match === "all")),
    [error, setError] = useState("");
  const [tagText, setTags] = useState(app?.tags.join(", ") ?? ""),
    [qa, setQA] = useState(app?.qa ?? ""),
    [selected, setSelected] = useState(app?.defaultQA);
  const repos = qa
    .trim()
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const defaultQA = selected && repos.includes(selected) ? selected : repos[0];
  const rules = {
    tags: parseTags(tagText),
    match: match ? "all" : "any",
    fields,
  };
  const sample = apps.findIndex((a) => a.id === app?.id);
  const preview = tickets.filter(
    (t) => (sample < 0 || sample === t.app) && qualifies(t, rules),
  );
  const labels = {
    team: "Team",
    name: "Application name",
    dev: "Dev URL",
    test: "Test URL",
    organization: "ADO organization",
    project: "ADO project",
    owner: "QA owner field",
    front: "Frontend · GitHub URL",
    back: "Backend · GitHub URL",
  };
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const get = (key: string) => String(data.get(key)).trim();
        try {
          await save(
            application({
              id: app?.id ?? crypto.randomUUID(),
              team: get("team"),
              defaultQA,
              name: get("name"),
              dev: get("dev"),
              test: get("test"),
              organization: get("organization"),
              project: get("project"),
              owner: get("owner"),
              front: get("front"),
              back: get("back"),
              qa: qa.trim(),
              states: envs.map(get),
              ...rules,
            }),
          );
        } catch (err) {
          setError(
            err instanceof Error ? err.message : "Cannot save application.",
          );
        }
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        {Object.entries(labels).map(([key, label]) => (
          <label key={key}>
            {label}
            <Input
              required
              name={key}
              defaultValue={app?.[key as keyof typeof labels]}
              type={label.includes("URL") ? "url" : "text"}
              maxLength={key === "name" ? 32 : undefined}
            />
          </label>
        ))}
      </div>
      <label>
        QA repositories (one URL per line)
        <Textarea required value={qa} onChange={(e) => setQA(e.target.value)} />
      </label>
      {defaultQA && (
        <label>
          Default QA repository
          <Choice
            label="Default QA repository"
            items={repos}
            value={repos.indexOf(defaultQA)}
            onChange={(i) => setSelected(repos[i])}
          />
        </label>
      )}
      <h3>Ticket states</h3>
      <div className="row">
        {envs.map((name, i) => (
          <label key={name}>
            {name} state
            <Input
              required
              pattern=".*\S.*"
              name={name}
              defaultValue={(app?.states ?? defaultStates)[i]}
            />
          </label>
        ))}
      </div>
      <label>
        Azure DevOps tags
        <Input
          name="tags"
          placeholder="storefront, release-dec-2026"
          value={tagText}
          onChange={(e) => setTags(e.target.value)}
        />
      </label>
      <Choice
        label="Match"
        items={["Any tag", "All tags"]}
        value={match}
        onChange={setMatch}
      />
      <div className="row spread">
        <h3>Custom fields</h3>
        <Button
          variant="outline"
          type="button"
          onClick={() => setFields([...fields, ["", ""]])}
        >
          Add field
        </Button>
      </div>
      <small>Match every field. Try Platform = Web or Priority = High.</small>
      {fields.map((row, i) => (
        <div className="row" key={i}>
          {row.map((value, j) => (
            <Input
              key={j}
              required
              pattern=".*\S.*"
              aria-label={j ? "Equals" : "Field name"}
              placeholder={j ? "Web" : "Platform"}
              value={value}
              onChange={(e) =>
                setFields(
                  fields.map((r, k) =>
                    k !== i
                      ? r
                      : r.map((v, l) => (l === j ? e.target.value : v)),
                  ),
                )
              }
            />
          ))}
          <Button
            variant="outline"
            type="button"
            onClick={() => setFields(fields.filter((_, k) => k !== i))}
          >
            Remove
          </Button>
        </div>
      ))}
      <section className="rounded-lg bg-accent p-3">
        <h3 aria-live="polite">{preview.length} matching demo tickets</h3>
        <ul className="max-h-32 overflow-auto text-sm" tabIndex={0}>
          {preview.map((t) => (
            <li key={t.id}>
              #{t.id} · {t.title}
            </li>
          ))}
        </ul>
      </section>
      {error && <p role="alert">{error}</p>}
      <Button>Save application</Button>
    </form>
  );
}
export type Run = {
  id: number;
  app: number;
  env: number;
  suite: string;
  repo: string;
  ticket?: Ticket;
  status: "Passed" | "Failed" | "Stopped" | "Running";
  end?: number;
};
export const initialRuns: Run[] = apps.map((a, i) => ({
  app: i,
  env: i % 2,
  suite: ["Smoke", "Regression", "Checkout"][i],
  status: i === 1 ? "Failed" : "Passed",
  repo: a.qa,
  id: 203 - i,
}));
export function NewRun({
  apps,
  ticket,
  app,
  env,
  start,
}: {
  apps: Application[];
  ticket?: Ticket;
  app: number;
  env: number;
  start: (run: Omit<Run, "id" | "status">) => void;
}) {
  const [a, setApp] = useState(ticket?.app ?? Math.max(app, 0)),
    [e, setEnv] = useState(ticket?.env ?? Math.max(env, 0)),
    [repo, setRepo] = useState(0),
    [suite, setSuite] = useState(0);
  const repos = apps[a].qa.split("\n"),
    suites = ["Smoke", "Regression", "End-to-end"];
  return (
    <>
      {ticket && (
        <p>
          #{ticket.id} · {ticket.title}
        </p>
      )}
      <label>
        Application
        <Choice
          disabled={!!ticket}
          label="Application"
          items={apps.map((x) => x.name)}
          value={a}
          onChange={(i) => {
            setApp(i);
            setRepo(0);
          }}
        />
      </label>
      <label>
        Environment
        <Choice
          disabled={!!ticket}
          label="Environment"
          items={envs}
          value={e}
          onChange={setEnv}
        />
      </label>
      <label>
        QA repository
        <Choice
          label="QA repository"
          items={repos}
          value={repo}
          onChange={setRepo}
        />
      </label>
      <label>
        Test suite
        <Choice
          label="Test suite"
          items={suites}
          value={suite}
          onChange={setSuite}
        />
      </label>
      <p>Simulated run · Playwright / Chromium</p>
      <Button
        onClick={() =>
          start({
            app: a,
            env: e,
            repo: repos[repo],
            suite: suites[suite],
            ticket,
          })
        }
      >
        Start run
      </Button>
    </>
  );
}
export function SettingsForm({
  prefs,
  save,
}: {
  prefs: Preferences;
  save: (p: Preferences) => Promise<void>;
}) {
  const [draft, setDraft] = useState(prefs),
    [error, setError] = useState(""),
    [tools, setTools] = useState<Record<string, boolean>>();
  useEffect(() => {
    window.relay
      .tools()
      .then(setTools)
      .catch(() => setTools({}));
  }, []);
  const choices = models[draft.agent];
  const options = {
    agent: ["Default agent", agents],
    ado: ["Azure DevOps", providers],
    github: ["GitHub", ["GitHub CLI (gh)", "REST API"]],
    scope: ["Automation scope", ["Team queue", "Assigned to me"]],
  } as const;
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        try {
          await save(
            preferences({
              ...draft,
              workspace: data.get("workspace"),
              limit: Number(data.get("limit")),
              minutes: Number(data.get("minutes")),
            }),
          );
        } catch (err) {
          setError(
            err instanceof Error ? err.message : "Cannot save settings.",
          );
        }
      }}
    >
      {Object.entries(options).map(([key, [label, items]]) => (
        <label key={key}>
          {label}
          <Choice
            label={label}
            items={[...items]}
            value={draft[key as keyof typeof options]}
            onChange={(i) =>
              setDraft({
                ...draft,
                [key]: i,
                model: key === "agent" ? "" : draft.model,
              })
            }
          />
        </label>
      ))}
      <label>
        Model
        <Choice
          label="Model"
          items={choices.map((m) => m || "Agent default")}
          value={choices.indexOf(draft.model)}
          onChange={(i) => setDraft({ ...draft, model: choices[i] })}
        />
      </label>
      <label>
        Workspace directory
        <Input required name="workspace" defaultValue={prefs.workspace} />
      </label>
      <label>
        Poll interval (minutes)
        <Input
          type="number"
          name="minutes"
          required
          min={1}
          max={60}
          defaultValue={prefs.minutes}
        />
      </label>
      <label>
        Parallel sessions
        <Input
          type="number"
          name="limit"
          required
          min={1}
          max={6}
          defaultValue={prefs.limit}
        />
      </label>
      <small role="status">
        {tools
          ? Object.entries(tools)
              .map(
                ([name, found]) =>
                  `${name}: ${found ? "installed" : "not found"}`,
              )
              .join(" · ") || "Tool check unavailable"
          : "Checking installed tools…"}
      </small>
      <small>
        Sign-in not checked. Use CLI sign-in or OS credential storage. Settings
        are local to this device.
      </small>
      {error && <p role="alert">{error}</p>}
      <Button>Save settings</Button>
    </form>
  );
}
