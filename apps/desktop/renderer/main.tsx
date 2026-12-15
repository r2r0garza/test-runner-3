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
import { Button } from "@/components/ui/button";
import { TableRow, TableCell as Cell } from "@/components/ui/table";
import { Choice, Grid, Label, Modal, Panels } from "./shared";
import { initialFilters, Overview } from "./Overview";
import {
  apps as samples,
  tickets,
  envs,
  matchesTags,
  type Ticket,
} from "./demo";
import {
  Configure,
  defaults,
  NewRun,
  initialRuns,
  SettingsForm,
} from "./forms";
import { Automation, Studio, useSessions } from "./sessions";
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
      {profile === "Live" ? (
        <>
          <header>
            <div className="row spread">
              {brand}
              {selector}
            </div>
          </header>
          <main className="stack">
            <h1>Set up Relay</h1>
            <section className="box pad stack">
              <h2>Add your first application</h2>
              <p>
                Your live workspace is empty. To get started, you’ll need your
                Dev and Test URLs, Azure DevOps project and QA repository.
              </p>
              <p>
                Live configuration is not available yet. Switch to Demo to
                explore sample tickets.
              </p>
              <Button className="w-fit" onClick={() => select(0)}>
                Switch to Demo
              </Button>
            </section>
          </main>
        </>
      ) : (
        profile && <Demo brand={brand} selector={selector} />
      )}
    </>
  );
}
type Popup =
  | { kind: "guide" | "settings" }
  | { kind: "detail"; ticket: Ticket }
  | { kind: "new"; ticket?: Ticket }
  | { kind: "configure"; index: number }
  | { kind: "result"; id: number };
function Demo({ brand, selector }: { brand: ReactNode; selector: ReactNode }) {
  const [page, setPage] = useState(0),
    [popup, show] = useState<Popup>(),
    [apps, setApps] = useState(samples),
    [filters, setFilters] = useState(initialFilters),
    [runs, setRuns] = useState(initialRuns),
    [chosen, choose] = useState(tickets[0]),
    [prefs, setPrefs] = useState(defaults),
    [synced, setSynced] = useState(false);
  const visible = tickets.filter((t) => matchesTags(t, apps)),
    state = useSessions(visible, apps, prefs);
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
      case "guide":
        return modal(
          "Relay demo",
          <>
            <p>
              All integrations and results are simulated. Changes reset when you
              leave Demo or reload.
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
            <code>
              {a.ado}/_workitems/edit/{t.id}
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
      case "configure":
        return modal(
          apps[data.index] ? "Configure application" : "Add application",
          <Configure
            app={apps[data.index]}
            save={(a) => {
              const updated = apps.slice();
              updated[data.index] = a;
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
            save={(p) => {
              setPrefs(p);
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
          <div className="row team">
            <span className="orange" />
            Team Orange
          </div>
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
          <Button
            variant="ghost"
            size="icon"
            aria-label="Demo guide"
            onClick={() => show({ kind: "guide" })}
          >
            <CircleHelp />
          </Button>
          <span className="avatar">JD</span>
        </div>
      </header>
      <main>
        <div className="row spread">
          <h1 tabIndex={-1}>{page ? pages[page] : "Team overview"}</h1>
          <div className="row gap-3">
            {!page && (
              <>
                <small role="status">
                  Synced {synced ? "just now" : "2 min ago"}
                </small>
                <Button variant="outline" onClick={() => setSynced(true)}>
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
            ) : page === 4 ? (
              <Button
                variant="outline"
                onClick={() => show({ kind: "settings" })}
              >
                <Settings />
                Settings
              </Button>
            ) : (
              <span className="pill test">Simulated browser</span>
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
            <div className="foot">Simulated Playwright results</div>
          </section>
        )}
        {page === 2 && (
          <Studio
            key={chosen.id}
            {...{ state, prefs, apps, pick, chosen }}
            tickets={visible}
          />
        )}
        {page === 3 && (
          <section className="box mt-6">
            <Grid
              columns={["Application", "Azure DevOps", "QA repositories", ""]}
            >
              {apps.map((a, i) => (
                <TableRow key={i} onClick={() => configure(i)}>
                  <Cell>
                    <Label index={i} name={a.name} />
                  </Cell>
                  <Cell>{a.ado}</Cell>
                  <Cell>{a.qa.split("\n").length}</Cell>
                  <Cell>
                    <Button variant="outline">
                      <Settings />
                      Configure
                    </Button>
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
