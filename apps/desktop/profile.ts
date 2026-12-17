import {browserSession,type BrowserSession,type Frame,type Input,type Launch} from './studio.ts';
import {tickets,flows,apps as samples} from './renderer/demo.ts';
import {setTimeout as wait} from 'node:timers/promises';
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  application,
  preferences,
  defaults,
  type Application,
  parseAdoUrl,
  type Preferences,
} from "./config.ts";
import { agents, type LoginHelper, type Session } from "./agents.ts";
import { detectTools } from "./tools.ts";
import { adoTickets, githubPullRequests, linkPullRequests, type Ticket } from "./integrations.ts";
import { jobId, workspaces, type Workspace } from "./workspaces.ts";
import { qaRuntime, type Account, type AccountInput, type QARequest, type QAView, type Vault } from './runtime.ts';
import {delivery,type Review,type ReviewRequest} from './delivery.ts';
type Run = { jobId: string; workspace?: Workspace };
export type LiveTicket = Ticket & Run & { attempts?: Run[] };
export type Profile = "Demo" | "Live";
export interface ProfileAPI {
  testAccounts(id:string,environment:number,account?:AccountInput):Promise<Account[]>;
  qa(id:string,input:QARequest):Promise<QAView>;
  review(id:string,input:ReviewRequest):Promise<Review>;
  browser(id:string,input:Input):Promise<Frame|undefined>;
  explore(url:string):Promise<void>;
  sample(id:number):Promise<string[]>;
  startAgent(id:string,repo:string,agent:number,model:string,login?:LoginHelper|string):Promise<Session>;
  createDevAttempt(id: string): Promise<string>;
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
export function openProfiles(path: string, vault?:Vault, dev = false) {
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
    if (dev) db.exec("CREATE TABLE IF NOT EXISTS dev_attempts(id TEXT PRIMARY KEY, base TEXT NOT NULL)");
    const attemptBase = dev ? db.prepare("SELECT base FROM dev_attempts WHERE id=?") : undefined;
    const attempts = dev ? db.prepare("SELECT id FROM dev_attempts WHERE base=? ORDER BY rowid") : undefined;
    const spaces = workspaces(db);
    const qa = qaRuntime(db,vault);
    const runner = agents(db);
    const publish=delivery(db);
    const browsers=new Map<string,BrowserSession>();
    function open(id:string,options:Launch){
      const url=URL.parse(options.url);
      if(!url||!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('Enter an HTTP(S) address without credentials, query or fragment.');
      browsers.get(id)?.close();
      const session=browserSession({...options,url:url.href});
      browsers.set(id,session);
      const close=session.close;
      session.close=()=>{if(browsers.get(id)===session)browsers.delete(id);close()};
      return session;
    }
    function stop(){qa.stop();runner.stop();for(const b of browsers.values())b.close()}
    const eligible = new Map<string, { app: Application; ticket: Ticket }>();
    const read = db.prepare("SELECT profile FROM preferences WHERE id=1");
    const save = db.prepare("UPDATE preferences SET profile=? WHERE id=1");
    return {
      stop,
      close: () => {stop();db.close()},
      request(trusted: boolean, action: string, args: unknown[]) {
        if (!trusted) throw Error("Untrusted sender");
        if (action === "get" && !args.length)
          return profile(read.get()?.profile);
        if (action === "tools" && !args.length) return detectTools();
        if(action==='testAccounts'){
          const [id,env,account]=args;
          if(read.get()?.profile!=='Live'||typeof id!=='string'||(env!==0&&env!==1)||![2,3].includes(args.length)||!db.prepare("SELECT 1 FROM applications WHERE profile='Live' AND id=?").get(id))throw Error('Select a saved Live application.');
          const scope=JSON.stringify([id,env]);
          if(account!==undefined)qa.saveAccount(scope,account as AccountInput);
          return qa.accounts(scope);
        }
        if(action==='browser'&&args.length===2&&typeof args[0]==='string'){
          const b=browsers.get(args[0]), input=args[1] as Input;
          if(!b)return;
          if(input?.op==='stop')return b.close();
          if(!['frame','take','resume','key','text','point','wheel'].includes(input?.op))throw Error('Invalid browser input');
          return b.call(input);
        }
        if(action==='explore'&&args.length===1&&typeof args[0]==='string'){
          const b=open('free',{url:args[0],criteria:[]});
          return b.call({op:'take'}).catch(e=>{b.close();throw e});
        }
        if(action==='sample'&&args.length===1&&read.get()?.profile==='Demo'){
          const ticket=tickets.find(t=>t.id===args[0]);if(!ticket)throw Error('Unknown sample');
          const base=samples[ticket.app];
          const saved=db.prepare("SELECT settings FROM applications WHERE profile='Demo' AND id=?").get(base.id);
          const app=saved?savedApplication(saved.settings):base;
          const sample=flows[ticket.index];
          const b=open(String(ticket.id),{url:ticket.env?app.test:app.dev,sample,criteria:[sample[3]]});
          return (async()=>{
            try{
              await b.ready;
              for(let i=0;i<8;){
                await wait(1000);
                if(await b.call({op:'paused'})) continue;
                if(i===5) {
                  try {await b.call({op:'click',role:'button',name:sample[1],criterion:1},true)}
                  catch(e){if(await b.call({op:'paused'}))continue;throw e}
                }
                i++;
              }
              return b.actions;
            }finally{b.close()}
          })();
        }
        if ((action === 'activity' || action === 'cancelAgent') && args.length===1 && typeof args[0]==='string' && read.get()?.profile==='Live')
          return action==='activity'?runner.read(args[0]):runner.cancel(args[0]);
        const createAttempt = dev && action === 'createDevAttempt' && args.length === 1;
        const checking=action==='qa'||action==='review';
        if (createAttempt || (checking && args.length===2) || (action === 'startAgent' && (args.length===4 || args.length===5)) || (action === "prepareWorkspace" && (args.length === 1 || args.length === 2))) {
          const [id] = args, repo = checking ? undefined : args[1];
          if (typeof id !== 'string') throw Error('Invalid run ID.');
          const base = String(attemptBase?.get(id)?.base ?? id);
          const match = eligible.get(base);
          if (read.get()?.profile !== "Live" || !match || (repo !== undefined && typeof repo !== "string"))
            throw Error("Refresh Live tickets before preparing a workspace.");
          const row = db.prepare("SELECT settings FROM applications WHERE profile='Live' AND id=?").get(match.app.id);
          if (!row || JSON.stringify(savedApplication(row.settings)) !== JSON.stringify(match.app))
            throw Error("Application settings changed. Refresh before starting.");
          const work = spaces.lookup(id);
          if (createAttempt) {
            if (!work || runner.read(id)?.status === 'running')
              throw Error('Stop the current session before starting fresh.');
            const attempt = `${base}-dev-${randomUUID()}`;
            db.prepare('INSERT INTO dev_attempts VALUES (?,?)').run(attempt, base);
            return attempt;
          }
          const personal = db.prepare("SELECT personal FROM preferences WHERE id=1").get()?.personal;
          const prefs = personal ? preferences(JSON.parse(String(personal))) : defaults;
          const prepare=()=>spaces.prepare(prefs.workspace, match.app, match.ticket, repo, id);
          if(action==='prepareWorkspace')return prepare();
          const {app,ticket}=match;
          const scope=JSON.stringify([app.id,ticket.environment]);
          if(checking){
            if(!work)throw Error('Prepare the ticket worktree first.');
            const target=[app.dev,app.test][ticket.environment];
            if(!target)throw Error('Check the application state mapping and refresh Live tickets.');
            const verify=async()=>{
              await prepare();
              if(eligible.get(base)!==match || read.get()?.profile!=='Live' || runner.read(String(id))?.status==='running')throw Error('Stop the session and refresh Live tickets before running.');
            };
            if(action==='review'&&(args[1] as ReviewRequest)?.op==='cancel')qa.cancel(work.directory);
            return verify().then(async()=>{
              if(publish.busy(work.directory))throw Error('Review in progress.');
              if(action==='review'){
                const input=args[1] as ReviewRequest;
                if(input?.op==='publish'&&qa.busy(work.directory))throw Error('Wait for testing to finish.');
                return publish.request(work,app.ado,ticket.id,ticket.acceptanceCriteria,qa.history(work.directory),input,verify);
              }
              return qa.request(work,scope,target,args[1] as QARequest,async()=>{
              const fresh=await adoTickets(app,prefs);
              if(!fresh.some(t=>jobId(app,t)===base))throw Error('Ticket state, eligibility or readiness changed. Refresh Live tickets and reopen Studio.');
              await verify();
            },ticket.id,ticket.environment?'Test':'Dev');});
          }
          if(work && (qa.busy(work.directory)||publish.busy(work.directory)))throw Error('Wait for the draft check to finish.');
          const {agent,model}=preferences({...prefs,agent:args[2],model:args[3]});
          const accounts=qa.accounts(scope);
          const requested=args[4] as string|LoginHelper|undefined;
          const ref=accounts.find(a=>a.role===requested);
          if(typeof requested==='string'&&!ref)throw Error('Account unavailable. Check Applications → Test accounts.');
          const login=ref ? {role:ref.role,username:ref.username,password:ref.password} : typeof requested==='object'&&requested ? {username:requested.username,password:requested.password} : undefined;
          return runner.start(id,agent,model,ticket,prepare,prefs.limit,criteria=>{
            const url=ticket.environment?app.test:app.dev;
            if(!ref)return open(id,{url,criteria});
            if(eligible.get(base)!==match || read.get()?.profile!=='Live')throw Error('Refresh Live tickets before signing in.');
            const values=qa.resolveLogin(ref,scope,spaces.lookup(id)!);
            return open(id,{url,criteria,login:{username:values[ref.username],password:values[ref.password]}});
          },login,accounts.map(({role,username,password})=>({role,username,password})));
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
              return {
                ...ticket, jobId: id, workspace: spaces.lookup(id),
                attempts: attempts?.all(id).map(row => {
                  const jobId = String(row.id);
                  return { jobId, workspace: spaces.lookup(jobId) };
                }),
              };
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
          for(const env of [0,1,null])db.prepare('DELETE FROM qa_accounts WHERE scope=?').run(JSON.stringify([id,env]));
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
        stop();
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
