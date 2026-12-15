import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Choice } from "./shared";
import {
  apps,
  envs,
  defaultStates,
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
  save: (a: Application) => void;
}) {
  const [fields, setFields] = useState(app?.fields || []),
    [match, setMatch] = useState(Number(app?.match === "all")),
    [error, setError] = useState("");
  const labels = {
    name: "Application name",
    dev: "Dev URL",
    test: "Test URL",
    ado: "Azure DevOps work items URL",
    front: "Frontend · GitHub URL",
    back: "Backend · GitHub URL",
  };
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const get = (key: string) => String(data.get(key)).trim();
        const qa = get("qa");
        if (
          qa
            .split("\n")
            .some((url) => !/^https?:\/\/\S+$/.test(url) || !URL.canParse(url))
        )
          return setError("Enter one full QA repository URL per line.");
        save({
          name: get("name"),
          dev: get("dev"),
          test: get("test"),
          ado: get("ado"),
          front: get("front"),
          back: get("back"),
          qa,
          states: envs.map(get),
          tags: get("tags")
            .toLowerCase()
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          match: match ? "all" : "any",
          fields: fields.map((row) => row.map((s) => s.trim())),
        });
      }}
    >
      <small>Demo only. Changes reset when you leave Demo or reload.</small>
      {Object.entries(labels).map(([key, label]) => (
        <label key={key}>
          {label}
          <Input
            required
            name={key}
            defaultValue={app?.[key as keyof typeof labels]}
            {...(key === "name"
              ? { maxLength: 32, pattern: ".*\\S.*" }
              : { type: "url", pattern: "https?://.+" })}
          />
        </label>
      ))}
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
          defaultValue={app?.tags.join(", ")}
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
      <label>
        QA automation · GitHub URLs (one per line)
        <Textarea required name="qa" defaultValue={app?.qa} />
      </label>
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
export const defaults = {
  agent: 0,
  ado: 0,
  github: 0,
  scope: 0,
  limit: 2,
  minutes: 5,
};
export type Preferences = typeof defaults;
export function SettingsForm({
  prefs,
  save,
}: {
  prefs: Preferences;
  save: (p: Preferences) => void;
}) {
  const [draft, setDraft] = useState(prefs);
  const options = {
    agent: ["Default agent", agents],
    ado: ["Azure DevOps", providers],
    github: ["GitHub", ["GitHub CLI (gh)", "REST API"]],
    scope: ["Automation scope", ["Team queue", "Assigned to me"]],
  } as const;
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        save({
          ...draft,
          limit: Number(data.get("limit")),
          minutes: Number(data.get("minutes")),
        });
      }}
    >
      {Object.entries(options).map(([key, [label, items]]) => (
        <label key={key}>
          {label}
          <Choice
            label={label}
            items={[...items]}
            value={draft[key as keyof Preferences]}
            onChange={(i) => setDraft({ ...draft, [key]: i })}
          />
        </label>
      ))}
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
      <small>Simulated connections. Changes apply to new sessions.</small>
      <Button>Save settings</Button>
    </form>
  );
}
