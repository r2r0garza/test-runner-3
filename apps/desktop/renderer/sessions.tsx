import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Art, Choice, Label, Panels } from "./shared";
import {
  agents,
  envs,
  flows,
  phases,
  providers,
  type Application,
  type Ticket,
} from "./demo";
import type { Session } from "../agents";
import { models, adoUrl, type Preferences } from "../config";
import type { Ticket as ProviderTicket } from "../integrations";
import { RichText } from "./RichText";

type Job = {
  ticket: Ticket;
  agent: number;
  repo: string;
  stage: number;
  preparing?: boolean;
  session?: Session;
  error?: string;
  workspace?: Ticket["workspace"];
};
const same = (a: Ticket, b: Ticket) =>
  a === b || (!!a.jobId && a.jobId === b?.jobId);
const running = (job: Job) => job.stage > 0 && job.stage < 7;
export function useSessions(
  tickets: Ticket[],
  apps: Application[],
  prefs: Preferences,
  canDispatch = true,
) {
  const [history, setJobs] = useState<Job[]>([]),
    [enabled, setEnabled] = useState(false),
    [last, setLast] = useState(0);
  const jobs = history.filter(
    (j) => !j.ticket.jobId || tickets.some((t) => same(t, j.ticket)),
  );
  const active = jobs.filter(running);
  const pending = tickets
    .filter(
      (t) =>
        (!prefs.scope || t.index % 3 !== 1) &&
        !t.workspace &&
        !jobs.some((j) => same(j.ticket, t)),
    )
    .reverse();
  function update(job: Job) {
    setJobs((old) => [job, ...old.filter((j) => !same(j.ticket, job.ticket))]);
  }
  async function start(
    ticket: Ticket,
    agent: number,
    repo: string,
    model = prefs.model,
  ) {
    if (!canDispatch) return;
    const workspace =
      jobs.find((j) => same(j.ticket, ticket))?.workspace ?? ticket.workspace;
    const job: Job = {
      ticket,
      agent,
      repo,
      stage: 1,
      preparing: !!ticket.jobId,
      workspace,
    };
    update(job);
    if (!ticket.jobId) return;
    const id = ticket.jobId;
    const timer = setInterval(async () => {
      const session = await window.relay.activity(id).catch(() => undefined);
      if (session?.status === "running")
        setJobs((list) =>
          list.map((j) =>
            same(j.ticket, ticket) && running(j)
              ? {
                  ...j,
                  session,
                  workspace: session.workspace,
                  preparing: !session.workspace,
                }
              : j,
          ),
        );
    }, 600);
    try {
      const session = await window.relay.startAgent(id, repo, agent, model);
      update({
        ...job,
        session,
        workspace: session.workspace ?? workspace,
        preparing: false,
        stage: session.status === "review" ? 7 : -1,
        error:
          session.status === "failed" ? session.events.at(-1)?.text : undefined,
      });
    } catch (error) {
      setJobs((list) =>
        list.map((j) =>
          same(j.ticket, ticket) && j.preparing
            ? { ...j, preparing: false, stage: -1, error: String(error) }
            : j,
        ),
      );
    } finally {
      clearInterval(timer);
    }
  }
  function poll() {
    setLast(Date.now());
  }
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(poll, prefs.minutes * 60000);
    return () => clearInterval(timer);
  }, [enabled, prefs.minutes]);
  useEffect(() => {
    if (
      !enabled ||
      !canDispatch ||
      !pending.length ||
      active.length >= prefs.limit
    )
      return;
    for (const ticket of pending.slice(0, prefs.limit - active.length))
      void start(ticket, prefs.agent, apps[ticket.app].defaultQA);
  }, [enabled, canDispatch, jobs, tickets, apps, prefs]);
  useEffect(() => {
    if (!active.length) return;
    const timer = setInterval(
      () =>
        setJobs((list) =>
          list.map((j) =>
            running(j) && !j.ticket.jobId ? { ...j, stage: j.stage + 1 } : j,
          ),
        ),
      2000,
    );
    return () => clearInterval(timer);
  }, [active.length]);
  return {
    active,
    jobs,
    pending,
    enabled,
    last,
    poll,
    update,
    start,
    canDispatch,
    toggle: () => {
      if (!enabled) poll();
      setEnabled(!enabled);
    },
  };
}
type SessionProps = {
  state: ReturnType<typeof useSessions>;
  prefs: Preferences;
  apps: Application[];
  pick: (ticket: Ticket) => void;
};
export function Automation({ state, prefs, apps, pick }: SessionProps) {
  const { enabled, last, poll, toggle, active, jobs, pending } = state;
  function group(title: string, list: Ticket[]) {
    return (
      <section className="box">
        <h2 className="toolbar">
          {title} <span className="num">{list.length}</span>
        </h2>
        {list.length ? (
          list.map((t) => {
            const job = jobs.find((j) => j.ticket === t);
            return (
              <Button
                variant="ghost"
                key={t.id}
                className="job"
                onClick={() => pick(t)}
              >
                <Art index={t.app} />
                <span>
                  <small>
                    #{t.id} · {apps[t.app].name} / {envs[t.env]}
                  </small>
                  <br />
                  {t.title}
                </span>
                <span className="ml-auto text-primary">
                  {job
                    ? job.error
                      ? "Session failed"
                      : job.stage === 7
                        ? "Review draft"
                        : "Stopped"
                    : agents[prefs.agent]}
                </span>
              </Button>
            );
          })
        ) : (
          <p className="foot">No tickets here.</p>
        )}
      </section>
    );
  }
  return (
    <div className="stack mt-6">
      <section className="box pad stack">
        <div className="row spread">
          <div>
            <h2>
              Local runner{" "}
              <span className={"pill " + (enabled ? "pass" : "")}>
                {enabled ? "On" : last ? "Paused" : "Off"}
              </span>
            </h2>
            <p>
              {providers[prefs.ado]} every {prefs.minutes} min ·{" "}
              {prefs.scope ? "Assigned to me" : "Team queue"} · Lowest ticket ID
              first
            </p>
          </div>
          <div className="row">
            <Button variant="outline" onClick={poll}>
              Poll now
            </Button>
            <Button onClick={toggle}>
              {enabled ? "Pause intake" : "Start automation"}
            </Button>
          </div>
        </div>
        <small>
          {last
            ? "Last poll " + new Date(last).toLocaleTimeString() + " · "
            : ""}
          Pausing lets active sessions finish.
        </small>
      </section>
      <h2>
        Active sessions{" "}
        <span className="num">
          {active.length} / {prefs.limit}
        </span>
      </h2>
      <div className="slots">
        {Array.from(
          { length: Math.max(active.length, prefs.limit) },
          (_, i) => {
            const j = active[i];
            return j ? (
              <Button
                variant="outline"
                className="box pad stack text-left h-auto whitespace-normal"
                key={j.ticket.id}
                onClick={() => pick(j.ticket)}
              >
                <span>
                  #{j.ticket.id} · {agents[j.agent]} ·{" "}
                  {j.preparing
                    ? "Preparing workspace"
                    : j.ticket.jobId
                      ? "Agent running"
                      : phases[j.stage]}
                </span>
                {j.ticket.title}
                <progress
                  className="w-full accent-primary"
                  max={7}
                  value={j.stage}
                />
              </Button>
            ) : (
              <p key={i} className="box pad">
                Slot {i + 1} · Idle
              </p>
            );
          },
        )}
      </div>
      {group(last ? "Waiting" : "Eligible tickets", pending)}
      {group(
        "Session history",
        jobs.filter((j) => !running(j)).map((j) => j.ticket),
      )}
    </div>
  );
}
function Draft({
  url,
  action,
  result,
  title,
  id,
}: {
  url: string;
  action: string;
  result: string;
  title: string;
  id: number;
}) {
  const locator = `getByRole('button', { name: ${JSON.stringify(action)} })`;
  const spec = `import { test, expect } from '@playwright/test'\n\ntest(${JSON.stringify(title)}, async ({ page }) => {\n  await page.goto(${JSON.stringify(url)})\n  await page.${locator}.click()\n  await expect(page.getByText(${JSON.stringify(result)})).toBeVisible()\n})`;
  return (
    <>
      <h3>{id}.spec.ts</h3>
      <small>Locators</small>
      <code>{locator}</code>
      <pre>{spec}</pre>
      <Button asChild variant="outline">
        <a
          download={`${id}.spec.ts`}
          href={"data:text/plain;charset=utf-8," + encodeURIComponent(spec)}
        >
          Download draft
        </a>
      </Button>
    </>
  );
}
function Freeform() {
  const [address, setAddress] = useState("https://www.google.com"),
    [site, setSite] = useState(address),
    [error, setError] = useState(""),
    [explored, setExplored] = useState(false);
  function load(explore: boolean) {
    try {
      const url = new URL(
        /^https?:\/\//i.test(address) ? address : "https://" + address,
      );
      if (!["http:", "https:"].includes(url.protocol)) throw Error();
      setSite(url.href);
      setError("");
      setExplored(explore);
    } catch {
      setError("Enter a valid website address.");
    }
  }
  return (
    <div className="studio">
      <section className="box">
        <form
          className="row bg-muted p-3"
          onSubmit={(e) => {
            e.preventDefault();
            load(false);
          }}
        >
          <Input
            aria-label="Address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <Button variant="outline">Load</Button>
        </form>
        <div className="viewport stack">
          <h2>{new URL(site).hostname}</h2>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              setExplored(true);
            }}
          >
            <Input aria-label="Search" placeholder="Search" />
            <Button variant="outline">Search</Button>
          </form>
          {explored && <p>Search results</p>}
        </div>
      </section>
      <section className="box pad stack content-start">
        <h2>Agent session</h2>
        <Button onClick={() => load(true)}>Start exploration</Button>
        {error && <p role="alert">{error}</p>}
        {explored ? (
          <Draft
            title="Search"
            url={site}
            action="Search"
            result="Search results"
            id={0}
          />
        ) : (
          <p>Simulated browser. No websites are contacted.</p>
        )}
      </section>
    </div>
  );
}
export function Studio({
  state,
  prefs,
  apps,
  pick,
  tickets,
  chosen,
}: SessionProps & { tickets: Ticket[]; chosen: Ticket }) {
  const [error, setError] = useState(false);
  const t =
    tickets.find((x) => same(x, chosen)) ??
    state.jobs.find((j) => same(j.ticket, chosen))?.ticket ??
    tickets[0];
  const job = state.jobs.find((j) => same(j.ticket, t)),
    stage = job?.stage ?? 0;
  const [selection, setSelection] = useState<{
    id: string;
    agent: number;
    model: string;
  }>();
  const [saved, setSaved] = useState<{ id: string; session: Session }>();
  const id = t?.jobId;
  useEffect(() => {
    if (id && !job)
      void window.relay
        .activity(id)
        .then((session) => {
          if (session) setSaved({ id, session });
        })
        .catch(() => {});
  }, [id, !!job]);
  const session =
    job?.session ?? (!job && saved?.id === id ? saved?.session : undefined);
  const [demoAgent, setAgent] = useState(job?.agent ?? prefs.agent),
    [repo, setRepo] = useState<string>();
  const options = t && !tickets.includes(t) ? [t, ...tickets] : tickets;
  function guided(ticket: Ticket) {
    const app = apps[ticket.app],
      repos = app.qa.split("\n"),
      url = ticket.env ? app.test : app.dev;
    const [area, action, result, description] = flows[ticket.index],
      busy = !!job && running(job);
    const { agent, model } = id
      ? selection?.id === id
        ? selection
        : prefs
      : { agent: demoAgent, model: "" };
    const workspace = job?.workspace ?? ticket.workspace;
    const currentRepo =
      workspace?.repo ??
      (busy ? job.repo : repo && repos.includes(repo) ? repo : app.defaultQA);
    return (
      <>
        <section className="box pad stack">
          <div className="row flex-wrap">
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                const id = String(new FormData(e.currentTarget).get("id"))
                  .trim()
                  .replace(/^#/, "");
                const found = options.find((x) => String(x.id) === id);
                setError(!found);
                if (found) pick(found);
              }}
            >
              <Input
                className="w-30"
                required
                name="id"
                aria-label="Ticket ID"
                placeholder="Ticket ID"
              />
              <Button variant="outline">Find ticket</Button>
            </form>
            <Choice
              label="Select ticket"
              value={options.indexOf(ticket)}
              items={options.map((x) => `#${x.id} · ${x.title}`)}
              onChange={(i) => pick(options[i])}
            />
            <span className="pill">{envs[ticket.env]}</span>
            <Label index={ticket.app} name={app.name} />
          </div>
          {error && <p role="alert">No matching ticket.</p>}
          <div className="row flex-wrap">
            QA repository
            <Choice
              label="QA repository"
              disabled={busy || !!workspace}
              items={workspace ? [workspace.repo] : repos}
              value={workspace ? 0 : repos.indexOf(currentRepo)}
              onChange={(i) => setRepo(repos[i])}
            />
            <Choice
              label="Session agent"
              disabled={busy}
              value={busy ? job.agent : agent}
              items={agents}
              onChange={(agent) =>
                id
                  ? setSelection({
                      id,
                      agent,
                      model: agent === prefs.agent ? prefs.model : "",
                    })
                  : setAgent(agent)
              }
            />
            {id && !busy && (
              <Choice
                label="Session model"
                items={models[agent].map((m) => m || "Provider default")}
                value={models[agent].indexOf(model)}
                onChange={(i) =>
                  setSelection({ id, agent, model: models[agent][i] })
                }
              />
            )}
            <Button
              disabled={!busy && (!state.canDispatch || job?.preparing)}
              onClick={() =>
                busy
                  ? id
                    ? void window.relay.cancelAgent(id)
                    : state.update({ ...job, stage: -1 })
                  : void state.start(ticket, agent, currentRepo, model)
              }
            >
              {busy
                ? "Stop session"
                : workspace
                  ? "Resume session"
                  : "Start session"}
            </Button>
          </div>
          {job?.preparing && (
            <p role="status">
              {busy
                ? "Preparing Git workspace…"
                : "Session stopped. Finishing Git preparation to preserve the workspace…"}
            </p>
          )}
          {job?.error && <p role="alert">{job.error}</p>}
          {workspace && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 break-all text-sm">
              <dt>Branch</dt>
              <dd>
                <code>{workspace.branch}</code>
              </dd>
              <dt>Base commit</dt>
              <dd>
                <code>{workspace.base}</code>
              </dd>
              <dt>Directory</dt>
              <dd>
                <code>{workspace.directory}</code>
              </dd>
            </dl>
          )}
        </section>
        <div className="studio">
          <section className="box">
            <div className="bg-muted p-3">{url}</div>
            <div className="viewport stack">
              {ticket.jobId ? (
                <>
                  <h2>{ticket.title}</h2>
                  <p>
                    {session?.status === "review"
                      ? "Review changes · Tests not verified"
                      : session?.status}
                  </p>
                </>
              ) : stage < 5 ? (
                <>
                  <h2>{ticket.title}</h2>
                  <p>
                    {job?.preparing
                      ? "Preparing workspace…"
                      : stage > 0
                        ? phases[stage] + "…"
                        : ticket.jobId
                          ? ""
                          : description}
                  </p>
                </>
              ) : (
                <>
                  <h2>{area}</h2>
                  <Button
                    onClick={() => job && state.update({ ...job, stage: 7 })}
                  >
                    {action}
                  </Button>
                  {stage === 7 && <h3>{result}</h3>}
                </>
              )}
            </div>
            <div className="foot">
              {ticket.jobId
                ? "Live Git workspace · Browser unavailable"
                : "Simulated app, repository and ticket data"}
            </div>
          </section>
          <section className="box pad stack content-start">
            <h2>Agent session</h2>
            <Panels
              items={{
                Activity: session ? (
                  <ol className="stack break-words whitespace-pre-wrap">
                    {session.events.map(({ kind, text }, i) => (
                      <li key={i}>
                        <strong>{kind}</strong> {text}
                      </li>
                    ))}
                  </ol>
                ) : job?.preparing ? (
                  <p>Waiting for Git workspace.</p>
                ) : stage > 0 ? (
                  phases.slice(1, stage + 1).map((s) => <p key={s}>{s}</p>)
                ) : (
                  <p>
                    {stage
                      ? "Stopped"
                      : "Start a session to explore this ticket."}
                  </p>
                ),
                Ticket: (
                  <>
                    <small>
                      {adoUrl(app)}/_workitems/edit/{ticket.id}
                    </small>
                    <h3>Description</h3>
                    {!ticket.jobId && <p>{description}</p>}
                    <p>Tags: {ticket.tags.join(", ") || "None"}</p>
                    {(ticket as Ticket & Partial<ProviderTicket>)
                      .description && (
                      <RichText
                        value={(ticket as Ticket & ProviderTicket).description}
                      />
                    )}
                    {(ticket as Ticket & Partial<ProviderTicket>)
                      .acceptanceCriteria && (
                      <>
                        <h3>Acceptance criteria</h3>
                        <RichText
                          value={
                            (ticket as Ticket & ProviderTicket)
                              .acceptanceCriteria
                          }
                        />
                      </>
                    )}
                    {(
                      ticket as Ticket & Partial<ProviderTicket>
                    ).attachments?.map((attachment) => (
                      <p key={attachment.url}>Attachment: {attachment.name}</p>
                    ))}
                    {(
                      ticket as Ticket & Partial<ProviderTicket>
                    ).pullRequests?.map((pr) => (
                      <div key={pr.url}>
                        <p>
                          <Button
                            variant="link"
                            className="h-auto p-0"
                            onClick={() =>
                              void window.relay.openExternal(pr.url)
                            }
                          >
                            {pr.title}
                          </Button>{" "}
                          · {pr.state}
                        </p>
                        {pr.files?.length ? (
                          <small>
                            Changed files:{" "}
                            {pr.files.map((file) => file.path).join(", ")}
                          </small>
                        ) : null}
                      </div>
                    ))}
                  </>
                ),
                Repo: (
                  <>
                    <h3>QA working directory</h3>
                    <p>{currentRepo}</p>
                    {workspace ? (
                      <div className="stack break-all">
                        <code>{workspace.directory}</code>
                        <h3>Artifacts</h3>
                        <code>{workspace.artifacts}</code>
                        {workspace.sources.map((source) => (
                          <div key={source.directory}>
                            <h3>{source.repo} (read-only)</h3>
                            <code>{source.revision}</code>
                            <p>{source.directory}</p>
                          </div>
                        ))}
                      </div>
                    ) : ticket.jobId ? (
                      <p>
                        Starting a session creates a separate Git worktree.
                        Stopping keeps your edits.
                      </p>
                    ) : (
                      <code>/workspace/{currentRepo.split("/").pop()}</code>
                    )}
                  </>
                ),
                Spec: ticket.jobId ? (
                  <>
                    <h3>Changed files</h3>
                    {session?.files.length ? (
                      session.files.map((f) => <p key={f}>{f}</p>)
                    ) : (
                      <p>No changes recorded.</p>
                    )}
                  </>
                ) : stage === 7 ? (
                  <Draft
                    url={url}
                    title={ticket.title}
                    id={ticket.id}
                    action={action}
                    result={result}
                  />
                ) : (
                  <p>
                    Locators and a Playwright draft appear after exploration.
                  </p>
                ),
              }}
            />
          </section>
        </div>
      </>
    );
  }
  return (
    <div className="mt-4">
      <Panels
        items={{
          "Ticket exploration": t ? (
            guided(t)
          ) : (
            <p>No matching tickets. Check application filters.</p>
          ),
          "Freeform URL": <Freeform />,
        }}
      />
    </div>
  );
}
