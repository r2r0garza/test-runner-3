import { DatabaseSync } from "node:sqlite";
import {
  application,
  preferences,
  defaults,
  type Application,
  parseAdoUrl,
  type Preferences,
} from "./config.ts";
import { agents, type Session } from "./agents.ts";
import { detectTools } from "./tools.ts";
import { adoTickets, githubPullRequests, linkPullRequests, type Ticket } from "./integrations.ts";
import { jobId, workspaces, type Workspace } from "./workspaces.ts";
export type LiveTicket = Ticket & { jobId: string; workspace?: Workspace };
export type Profile = "Demo" | "Live";
export interface ProfileAPI {
  startAgent(id:string,repo:string,agent:number,model:string):Promise<Session>;
  activity(id:string):Promise<Session|undefined>;
  cancelAgent(id:string):Promise<void>;
  getProfile(): Promise<Profile>;
  getConfig(
    profile: Profile,
  ): Promise<{ apps: Application[]; prefs: Preferences }>;
  saveApplication(profile: Profile, app: Application): Promise<Application>;
  deleteLiveApplication(id: string): Promise<void>;
  savePreferences(prefs: Preferences): Promise<Preferences>;
  tools(): Promise<Record<string, boolean>>;
  openExternal(url: string): Promise<void>;
  refresh(app: Application, prefs: Preferences): Promise<{ tickets: LiveTicket[]; pullRequests: unknown[] }>;
  prepareWorkspace(id: string, repo?: string): Promise<Workspace>;
  setProfile(value: Profile): Promise<Profile>;
}
function profile(value: unknown): Profile {
  if (value !== "Demo" && value !== "Live") throw Error("Invalid profile");
  return value;
}
function savedApplication(settings: unknown) {
  const saved = JSON.parse(String(settings));
  if (!saved.ado && saved.organization && saved.project)
    saved.ado = `https://dev.azure.com/${encodeURIComponent(saved.organization)}/${encodeURIComponent(saved.project)}`;
  return application(saved);
}
export function openProfiles(path: string) {
  const db = new DatabaseSync(path);
  try {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === 0)
      db.exec(`BEGIN IMMEDIATE;
 CREATE TABLE preferences(id INTEGER PRIMARY KEY CHECK(id=1), profile TEXT NOT NULL CHECK(profile IN ('Demo','Live')));
 INSERT INTO preferences VALUES(1,'Demo'); PRAGMA user_version=1; COMMIT;`);
    if (version === 0 || version === 1)
      db.exec(`BEGIN IMMEDIATE;
    ALTER TABLE preferences ADD COLUMN personal TEXT;
    CREATE TABLE applications(profile TEXT NOT NULL, id TEXT NOT NULL, settings TEXT NOT NULL, PRIMARY KEY(profile,id));
    PRAGMA user_version=2; COMMIT;`);
    else if (version !== 2) throw Error("Unsupported Relay database version");
    const spaces = workspaces(db);
    const runner = agents(db);
    const eligible = new Map<string, { app: Application; ticket: Ticket }>();
    const read = db.prepare("SELECT profile FROM preferences WHERE id=1");
    const save = db.prepare("UPDATE preferences SET profile=? WHERE id=1");
    return {
      stop: runner.stop,
      close: () => {runner.stop();db.close()},
      request(trusted: boolean, action: string, args: unknown[]) {
        if (!trusted) throw Error("Untrusted sender");
        if (action === "get" && !args.length)
          return profile(read.get()?.profile);
        if (action === "tools" && !args.length) return detectTools();
        if ((action === 'activity' || action === 'cancelAgent') && args.length===1 && typeof args[0]==='string' && read.get()?.profile==='Live')
          return action==='activity'?runner.read(args[0]):runner.cancel(args[0]);
        if ((action === 'startAgent' && args.length===4) || (action === "prepareWorkspace" && (args.length === 1 || args.length === 2))) {
          const [id, repo] = args;
          const match = typeof id === "string" && eligible.get(id);
          if (read.get()?.profile !== "Live" || !match || (repo !== undefined && typeof repo !== "string"))
            throw Error("Refresh Live tickets before preparing a workspace.");
          const row = db.prepare("SELECT settings FROM applications WHERE profile='Live' AND id=?").get(match.app.id);
          if (!row || JSON.stringify(savedApplication(row.settings)) !== JSON.stringify(match.app))
            throw Error("Application settings changed. Refresh before starting.");
          const personal = db.prepare("SELECT personal FROM preferences WHERE id=1").get()?.personal;
          const prefs = personal ? preferences(JSON.parse(String(personal))) : defaults;
          const prepare=()=>spaces.prepare(prefs.workspace, match.app, match.ticket, repo);
          if(action==='prepareWorkspace')return prepare();
          const {agent,model}=preferences({...prefs,agent:args[2],model:args[3]});
          return runner.start(String(id),agent,model,match.ticket,prepare,prefs.limit);
        }
        if (action === "refresh" && args.length === 2) {
          if (read.get()?.profile !== "Live") throw Error("Live provider request required");
          const app = application(args[0]);
          const prefs = preferences(args[1]);
          for (const [id, item] of eligible) if (item.app.id === app.id) eligible.delete(id);
          return Promise.all([
            adoTickets(app, prefs),
            (async () => {
              const repositories = [app.front, app.back, ...app.qa.split("\n")].map((repo) => repo.replace(/^https:\/\/github\.com\//, ""));
              const invalid = repositories.find((repo) => !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo));
              if (invalid) throw Error("GitHub repository must be a github.com owner/repository URL.");
              return Promise.all(repositories.map((repo) => githubPullRequests(repo)));
            })(),
          ]).then(([tickets, pullRequests]) => {
            const linkedTickets = linkPullRequests(tickets, pullRequests.flat());
            const live = linkedTickets.map(ticket => {
              const id = jobId(app, ticket);
              eligible.set(id, { app, ticket });
              return { ...ticket, jobId: id, workspace: spaces.lookup(id) };
            });
            return { tickets: live, pullRequests: pullRequests.flat() };
          });
        }
        if (action === "config" && args.length === 1) {
          const personal = db
            .prepare("SELECT personal FROM preferences WHERE id=1")
            .get()?.personal;
          const rows = db
            .prepare(
              "SELECT settings FROM applications WHERE profile=? ORDER BY rowid",
            )
            .all(profile(args[0]));
          return {
            apps: rows.map((row) => savedApplication(row.settings)),
            prefs: personal
              ? preferences(JSON.parse(String(personal)))
              : defaults,
          };
        }
        if (action === "application" && args.length === 2) {
          const a = application(args[1]);
          if (args[0] === "Live") eligible.clear();
          db.prepare(
            "INSERT INTO applications VALUES(?,?,?) ON CONFLICT(profile,id) DO UPDATE SET settings=excluded.settings",
          ).run(profile(args[0]), a.id, JSON.stringify(a));
          return a;
        }
        if (action === "deleteLiveApplication" && args.length === 1) {
          const [id] = args;
          if (typeof id !== "string" || read.get()?.profile !== "Live")
            throw Error("Invalid Live application request");
          const result = db
            .prepare("DELETE FROM applications WHERE profile='Live' AND id=?")
            .run(id);
          if (result.changes !== 1) throw Error("Application not found");
          eligible.clear();
          return;
        }
        if (action === "preferences" && args.length === 1) {
          const p = preferences(args[0]);
          db.prepare("UPDATE preferences SET personal=? WHERE id=1").run(
            JSON.stringify(p),
          );
          return p;
        }
        if (action !== "set" || args.length !== 1)
          throw Error("Invalid profile request");
        const value = profile(args[0]);
        runner.stop();
        eligible.clear();
        if (save.run(value).changes !== 1) throw Error("Missing profile");
        return value;
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
