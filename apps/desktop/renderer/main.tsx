import { useState, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Bot,
  CircleHelp,
  Layers,
  LayoutGrid,
  Plus,
  RefreshCw,
  History,
  Settings,
} from "lucide-react";
import type { Profile, ProfileAPI } from "../profile";
import { liveTicket } from "./live";
import { RichText } from "./RichText";
import { Button } from "@/components/ui/button";
import { TableRow, TableCell as Cell } from "@/components/ui/table";
import { TestAccounts } from './DraftRun';
import { Choice, Grid, Label, Modal, Panels } from "./shared";
import { initialFilters, Overview } from "./Overview";
import { apps as samples, tickets, envs, qualifies, type Ticket } from "./demo";
import { Configure, NewRun, initialRuns, SettingsForm } from "./forms";
import { Automation, Studio, useSessions } from "./sessions";
import { defaults, adoUrl } from "../config";
import "./theme.css";
declare global {
  interface Window {
    relay: ProfileAPI;
  }
}
const pages = [
    "Overview",
    "Test runs",
    "Agent studio",
    "Applications",
    "Automation",
  ],
  icons = [LayoutGrid, History, Bot, Layers, Settings];
const profiles: Profile[] = ["Demo", "Live"];
function Shell() {
  const [profile, setProfile] = useState<Profile>(),
    [error, setError] = useState("");
  useEffect(() => {
    window.relay
      .getProfile()
      .then(setProfile)
      .catch(() => setError("Cannot read your Relay profile. Restart Relay."));
  }, []);
  async function select(index: number) {
    try {
      setProfile(await window.relay.setProfile(profiles[index]));
      setError("");
    } catch {
      setError("Could not save your profile. Try again.");
    }
  }
  const brand = (
    <div className="row brand">
      <img alt="" src={new URL("./assets/logo.svg", import.meta.url).href} />
      Relay
    </div>
  );
  const selector = profile && (
    <Choice
      label="Profile"
      items={profiles}
      value={profiles.indexOf(profile)}
      onChange={select}
    />
  );
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {profile && (
        <Workspace
          key={profile}
          profile={profile}
          brand={brand}
          selector={selector}
        />
      )}
    </>
  );
}
type Popup =
  | { kind: "guide" | "settings" }
  | { kind: "detail"; ticket: Ticket }
  | { kind: "new"; ticket?: Ticket }
  | { kind: "accounts"; index: number }
  | { kind: "configure"; index: number }
  | {
      kind: "delete";
      app: (typeof samples)[number];
      error?: string;
      busy?: boolean;
    }
  | { kind: "result"; id: number };
function Workspace({
  profile,
  brand,
  selector,
}: {
  profile: Profile;
  brand: ReactNode;
  selector: ReactNode;
}) {
  const live = profile === "Live";
  const [loading, setLoading] = useState("Loading settings…");
  const [page, setPage] = useState(live ? 3 : 0),
    [popup, show] = useState<Popup>(),
    [apps, setApps] = useState(live ? [] : samples),
    [filters, setFilters] = useState(initialFilters),
    [runs, setRuns] = useState(live ? [] : initialRuns),
    [chosen, choose] = useState<Ticket>(tickets[0]),
    [prefs, setPrefs] = useState(defaults),
    [synced, setSynced] = useState(false),
    [liveTickets, setLiveTickets] = useState<{ app: number; ticket: Ticket }[]>([]),
    [syncError, setSyncError] = useState("");
  async function refreshLive() {
    if (!live || !apps.length) return;
    setSyncError("Refreshing live providers…");
    try {
      const results = await Promise.all(apps.map((application) => window.relay.refresh(application, prefs)));
      const counts = new Map<string, number>();
      for (const result of results) for (const ticket of result.tickets) counts.set(String(ticket.id), (counts.get(String(ticket.id)) ?? 0) + 1);
      setLiveTickets(results.flatMap((result, app) => result.tickets.filter((ticket) => counts.get(String(ticket.id)) === 1).map((ticket) => ({ app, ticket: liveTicket(ticket, app) }))));
      setSyncError("");
      setSynced(true);
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "Refresh failed.");
    }
  }
  useEffect(() => {
    window.relay
      .getConfig(profile)
      .then(({ apps, prefs }) => {
        const merged = new Map((live ? [] : samples).map((a) => [a.id, a]));
        for (const a of apps) merged.set(a.id, a);
        setApps([...merged.values()]);
        if (live) setPage(apps.length ? 0 : 3);
        setPrefs(prefs);
        setLoading("");
      })
      .catch(() => setLoading("Cannot read settings. Restart Relay."));
  }, [profile, live]);
  useEffect(() => {
    if (!live || loading || !apps.length) return;
    const timer = setTimeout(() => void refreshLive(), synced ? prefs.minutes * 60_000 : 0);
    return () => clearTimeout(timer);
  }, [live, loading, apps, prefs, synced]);
  const visible = live
    ? liveTickets.map(({ ticket }) => ticket)
    : tickets.filter((t) => qualifies(t, apps[t.app])), 
    state = useSessions(visible, apps, prefs, !live || !syncError);
  useEffect(() => {
    const next = Math.min(
      ...runs.map((r) => (r.status === "Running" && r.end ? r.end : Infinity)),
    );
    if (!isFinite(next)) return;
    const timer = setTimeout(
      () =>
        setRuns((list) =>
          list.map((r) =>
            r.status === "Running" && r.end && r.end <= Date.now()
              ? { ...r, status: "Passed" }
              : r,
          ),
        ),
      Math.max(0, next - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [runs]);
  if (loading) return <main role="status">{loading}</main>;
  function go(i: number) {
    show(undefined);
    setPage(i);
    window.scrollTo(0, 0);
  }
  function pick(t: Ticket) {
    choose(t);
    go(2);
  }
  function configure(index: number) {
    show({ kind: "configure", index });
  }
  function run(ticket?: Ticket) {
    if (live) return ticket ? pick(ticket) : go(2);
    show({ kind: "new", ticket });
  }
  function dialog(data: Popup) {
    function modal(title: string, body: ReactNode) {
      return (
        <Modal close={() => show(undefined)} title={title}>
          {body}
        </Modal>
      );
    }
    switch (data.kind) {
      case 'accounts': {
        const app=apps[data.index];
        return modal(`${app.name} · Test accounts`, <TestAccounts id={app.id}/>);
      }
      case "guide":
        return modal(
          "Relay demo",
          <>
            <p>
              Integrations and results are simulated. Only settings and
              application rules persist.
            </p>
            <Panels
              items={Object.fromEntries(
                ["Queue", "Runs", "Agent"].map((name, i) => [
                  name,
                  <>
                    <p>
                      {
                        [
                          "Choose an application, then open a ticket to inspect its environment and tags.",
                          "Select a suite in New run, then open the run to review or stop it.",
                          "Explore a ticket or URL to inspect sample locators and download a Playwright draft.",
                        ][i]
                      }
                    </p>
                    <Button onClick={() => go(i)}>Open {pages[i]}</Button>
                  </>,
                ]),
              )}
            />
          </>,
        );
      case "detail": {
        const t = data.ticket,
          a = apps[t.app];
        return modal(
          `#${t.id} · ${t.title}`,
          <>
            <Label index={t.app} name={a.name} />
            <p>
              {a.states[t.env]} · {envs[t.env]} environment
            </p>
            <small>Tags: {t.tags.join(", ") || "None"}</small>
            {(t as Ticket & Partial<import("../integrations").Ticket>).description && <RichText value={(t as Ticket & import("../integrations").Ticket).description} />}
            {(t as Ticket & Partial<import("../integrations").Ticket>).acceptanceCriteria && <><h3>Acceptance criteria</h3><RichText value={(t as Ticket & import("../integrations").Ticket).acceptanceCriteria} /></>}
            {(t as Ticket & Partial<import("../integrations").Ticket>).pullRequests?.map((pr) => <div key={pr.url}><p><Button variant="link" className="h-auto p-0" onClick={() => void window.relay.openExternal(pr.url)}>{pr.title}</Button> · {pr.state}</p>{pr.files?.length ? <small>Changed files: {pr.files.map((file) => file.path).join(", ")}</small> : null}</div>)}
            <code>
              {adoUrl(a)}/_workitems/edit/{t.id}
            </code>
            <div className="row justify-end">
              <Button variant="outline" onClick={() => pick(t)}>
                <Bot />
                Open in studio
              </Button>
              <Button onClick={() => run(t)}>New run</Button>
            </div>
          </>,
        );
      }
      case "delete": {
        const { app, busy } = data;
        const close = () => {
          if (!busy) show(undefined);
        };
        async function remove() {
          show({ kind: "delete", app, busy: true });
          try {
            await window.relay.deleteLiveApplication(app.id);
            setApps((list) => list.filter((a) => a.id !== app.id));
            show(undefined);
          } catch {
            show({
              kind: "delete",
              app,
              error:
                "Could not delete this application. Reload Relay and try again.",
            });
          }
        }
        return (
          <Modal title={`Delete ${app.name}?`} close={close}>
            <p>
              This permanently removes the local configuration for {app.name} on{" "}
              {app.team}. Your Azure DevOps project and repositories won’t be
              deleted.
            </p>
            {data.error && <p role="alert">{data.error}</p>}
            <div className="row justify-end">
              <Button variant="outline" disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button variant="destructive" disabled={busy} onClick={remove}>
                Delete application
              </Button>
            </div>
          </Modal>
        );
      }
      case "configure":
        return modal(
          apps[data.index] ? "Configure application" : "Add application",
          <Configure
            app={apps[data.index]}
            save={async (a) => {
              const updated = apps.slice();
              updated[data.index] = await window.relay.saveApplication(
                profile,
                a,
              );
              setApps(updated);
              setFilters({ ...filters, offset: 0 });
              show(undefined);
            }}
          />,
        );
      case "settings":
        return modal(
          "Personal settings",
          <SettingsForm
            prefs={prefs}
            save={async (p) => {
              setPrefs(await window.relay.savePreferences(p));
              show(undefined);
            }}
          />,
        );
      case "new":
        return modal(
          "New test run",
          <NewRun
            apps={apps}
            ticket={data.ticket}
            app={filters.app}
            env={filters.env}
            start={(r) => {
              setRuns([
                {
                  ...r,
                  id: runs[0].id + 1,
                  status: "Running",
                  end: Date.now() + 8000,
                },
                ...runs,
              ]);
              go(1);
            }}
          />,
        );
      case "result": {
        const r = runs.find((r) => r.id === data.id)!;
        return modal(
          `Run #${r.id} · ${r.status}`,
          <>
            <p>
              {apps[r.app].name} / {envs[r.env]} / {r.suite}
            </p>
            {r.ticket && (
              <p>
                #{r.ticket.id} · {r.ticket.title}
              </p>
            )}
            <code>{r.repo}</code>
            {
              {
                Running: "Executing test suite…",
                Passed: "12 of 12 tests passed.",
                Failed:
                  "11 passed, 1 failed. User edit: Save button did not appear within 5 seconds.",
                Stopped: "Run stopped.",
              }[r.status]
            }
            {r.status === "Running" && (
              <Button
                onClick={() =>
                  setRuns(
                    runs.map((x) =>
                      x === r ? { ...r, status: "Stopped" } : x,
                    ),
                  )
                }
              >
                Stop run
              </Button>
            )}
          </>,
        );
      }
    }
  }
  return (
    <>
      <header>
        <div className="row">
          {brand}
          {!live && (
              <div className="row team">
                <span className="orange" />
                {apps.every((a) => a.team === apps[0].team)
                  ? apps[0].team
                  : "All teams"}
              </div>
          )}
              <nav>
                {pages.map((name, i) => {
                  const Icon = icons[i];
                  return (
                    <Button
                      variant="ghost"
                      key={name}
                      aria-current={page === i ? "page" : undefined}
                      onClick={() => go(i)}
                    >
                      <Icon />
                      {name}
                    </Button>
                  );
                })}
              </nav>
          {selector}
          {live ? (
            <Button
              variant="outline"
              onClick={() => show({ kind: "settings" })}
            >
              <Settings />
              Settings
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Demo guide"
                onClick={() => show({ kind: "guide" })}
              >
                <CircleHelp />
              </Button>
              <span className="avatar">JD</span>
            </>
          )}
        </div>
      </header>
      <main>
        <div className="row spread">
          <h1 tabIndex={-1}>
            {live && !apps.length && page === 3
              ? "Set up Relay"
              : page
                ? pages[page]
                : "Team overview"}
          </h1>
          <div className="row gap-3">
            {(!page || live) && (
              <>
                {live && <small role="status">{syncError ? `Refresh failed; ${liveTickets.length ? "showing stale results" : "no successful results yet"}` : synced ? "Synced" : "Waiting for first refresh"}</small>}
                <Button variant="outline" disabled={!live || !apps.length} onClick={() => void refreshLive()}>
                  <RefreshCw />
                  Sync
                </Button>
              </>
            )}
            {page < 2 ? (
              <Button onClick={() => run()}>
                <Plus />
                New run
              </Button>
            ) : page === 3 ? (
              <Button onClick={() => configure(apps.length)}>
                <Plus />
                Add application
              </Button>
            ) : live ? null : page === 4 ? (
              <Button
                variant="outline"
                onClick={() => show({ kind: "settings" })}
              >
                <Settings />
                Settings
              </Button>
            ) : (
              <span className="pill test">Local Chromium samples</span>
            )}
          </div>
        </div>
        {page === 0 && (
          <>
            <Button variant="outline" className="mt-3" onClick={() => go(4)}>
              Automation · {state.active.length} active
            </Button>
            <Overview
              {...{ apps, filters, setFilters, configure, run }}
              tickets={visible}
              detail={(ticket) => show({ kind: "detail", ticket })}
            />
          </>
        )}
        {page === 1 && (
          <section className="box mt-6">
            <Grid
              columns={[
                "Run",
                "Application",
                "Suite",
                "Environment",
                "Result",
                "",
              ]}
            >
              {runs.map((r) => (
                <TableRow
                  key={r.id}
                  onClick={() => show({ kind: "result", id: r.id })}
                >
                  <Cell>#{r.id}</Cell>
                  <Cell>
                    <Label index={r.app} name={apps[r.app].name} />
                  </Cell>
                  <Cell>{r.suite}</Cell>
                  <Cell>{envs[r.env]}</Cell>
                  <Cell>
                    <span
                      className={
                        "pill " +
                        (r.status === "Passed"
                          ? "pass"
                          : r.status === "Failed"
                            ? "fail"
                            : "")
                      }
                    >
                      {r.status}
                    </span>
                  </Cell>
                  <Cell>
                    <Button variant="outline">Details</Button>
                  </Cell>
                </TableRow>
              ))}
            </Grid>
            <div className="foot">{live ? 'Live run history is not available yet. View draft results in Agent studio.' : 'Simulated Playwright results'}</div>
          </section>
        )}
        {page === 2 && (
          <Studio
            key={chosen.jobId ?? chosen.id}
            {...{ state, prefs, apps, pick, chosen }}
            tickets={state.studioTickets}
          />
        )}
        {live && !apps.length && <p className="mt-3">Add your first application. Configuration is local.</p>}
        {live && syncError && <p className="mt-3" role="alert">{syncError}</p>}
        {page === 3 && apps.length > 0 && (
          <section className="box mt-6">
            <Grid
              columns={[
                "Application",
                "Team",
                "Azure DevOps",
                "QA repositories",
                "",
              ]}
            >
              {apps.map((a, i) => (
                <TableRow key={a.id} onClick={() => configure(i)}>
                  <Cell>
                    <Label index={i} name={a.name} />
                  </Cell>
                  <Cell>{a.team}</Cell>
                  <Cell>{adoUrl(a)}</Cell>
                  <Cell>{a.qa.split("\n").length}</Cell>
                  <Cell>
                    <Button variant="outline">
                      <Settings />
                      Configure
                    </Button>
                    {live && <Button variant="outline" className="ml-2" onClick={e=>{e.stopPropagation();show({kind:'accounts',index:i})}}>Test accounts</Button>}
                    {live && (
                      <Button
                        variant="ghost"
                        className="ml-2 text-destructive"
                        aria-label={`Delete ${a.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          show({ kind: "delete", app: a });
                        }}
                      >
                        Delete
                      </Button>
                    )}
                  </Cell>
                </TableRow>
              ))}
            </Grid>
          </section>
        )}
        {page === 4 && <Automation {...{ state, prefs, apps, pick }} />}
      </main>
      {popup && dialog(popup)}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Shell />);
