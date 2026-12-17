import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { parseEnv } from "node:util";
import { git, unpublishedSpecs, type Workspace } from "./workspaces.ts";
import { snapshot } from "./review.ts";
import { randomUUID } from "node:crypto";
import { copyFileSync, constants } from "node:fs";

export type Evidence = {
  id: string;
  ticket: number;
  environment: string;
  target: string;
  branch: string;
  head: string;
  tree: string;
  spec: string;
  project: string;
  started: number;
  duration: number;
  status:
    | "running"
    | "passed"
    | "failed"
    | "untested"
    | "cancelled"
    | "infrastructure";
  results: { file: string; status: string; criteria: number[] }[];
  traces: string[];
};
async function availableSpecs(work: Workspace) {
  const tracked = (await git(work.directory, "ls-files", "-z"))
    .split("\0")
    .filter(
      (f) =>
        /\.(spec|test)\.[cm]?[jt]sx?$/i.test(f) &&
        existsSync(join(work.directory, f)),
    );
  return [...new Set([...(await unpublishedSpecs(work)), ...tracked])];
}

export type Account = {
  role: string;
  username: string;
  password: string;
  file?: string;
  shared?: boolean;
};
export type AccountInput = Account & { login?: string; secret?: string };
export type QARequest = {
  op: "inspect" | "approve" | "discover" | "run" | "suite";
  spec?: string;
  approval?: string;
  role?: string;

  project?: string;
};
const pin = "1.65.0";
const axePackages = { "axe-core": "4.10.3", "@axe-core/playwright": "4.10.2" };
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
function credentials(account: Account, work?: Workspace) {
  const { file, username, password } = account;
  try {
    if (typeof file !== "string") throw Error();
    const path = realpathSync(file),
      stat = lstatSync(path);
    if (
      !isAbsolute(file) ||
      !/^\.env(?:\.[\w.-]+)?$/.test(basename(path)) ||
      path.includes("/.relay/") ||
      (work && path.startsWith(work.directory + "/")) ||
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size > 1024 * 1024
    )
      throw Error();
    const values = parseEnv(readFileSync(path, "utf8"));
    if (!values[username] || !values[password]) throw Error();
    return { [username]: values[username], [password]: values[password] };
  } catch {
    throw Error(
      "Account unavailable. Check the external .env path and both variable names.",
    );
  }
}
function resolveSuite(work: Workspace, spec: string, project: string) {
  const root = work.directory,
    file = join(root, spec);
  if (
    relative(root, file) !== spec ||
    realpathSync(file) !== file ||
    !lstatSync(file).isFile()
  )
    throw Error("Refresh the draft selection.");
  const files: Record<string, string> = {};
  function read(path: string) {
    if (realpathSync(path) !== path)
      throw Error("Unexpected link in suite setup.");
    return (files[path] = readFileSync(path, "utf8"));
  }
  let config = "",
    manifest = "",
    lock = "";
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const find = (names: string[]) =>
      names.map((n) => join(dir, n)).filter((n) => existsSync(n));
    const configs = find(
      ["ts", "js", "mts", "mjs", "cts", "cjs"].map(
        (ext) => "playwright.config." + ext,
      ),
    );
    const locks = find([
      "package-lock.json",
      "pnpm-lock.yaml",
      "yarn.lock",
      "bun.lock",
      "bun.lockb",
    ]);
    if ((!config && configs.length > 1) || (!lock && locks.length > 1))
      throw Error("Resolve ambiguous Playwright configs or lockfiles.");
    config ||= configs[0];
    const pkg = find(["package.json"])[0];
    if (pkg) {
      manifest ||= pkg;
      read(pkg);
    }
    lock ||= locks[0] ?? "";
    if (dir === root) break;
  }
  if (!config) throw Error("Add a Playwright config above the selected draft.");
  const source = read(config);
  function packageInfo(path: string) {
    try {
      return JSON.parse(files[path]);
    } catch {
      throw Error("Repair invalid package.json before setup.");
    }
  }
  // An enclosing app's lockfile does not supply a runner for an embedded, manifest-free suite.
  if (
    manifest &&
    dirname(config).startsWith(dirname(manifest) + "/") &&
    (!lock || !dirname(lock).startsWith(dirname(manifest) + "/"))
  ) {
    const pkg = packageInfo(manifest);
    if (
      !pkg.devDependencies?.["@playwright/test"] &&
      !pkg.dependencies?.["@playwright/test"] &&
      !pkg.optionalDependencies?.["@playwright/test"] &&
      !pkg.peerDependencies?.["@playwright/test"]
    ) {
      manifest = lock = "";
    }
  }
  if (manifest && !lock)
    throw Error(
      "Commit an npm or pnpm lockfile before installing dependencies.",
    );
  if (
    lock &&
    (!manifest ||
      !["package-lock.json", "pnpm-lock.yaml"].includes(basename(lock)))
  )
    throw Error(
      "Use a package manifest with a supported npm or pnpm lockfile.",
    );
  const cwd = dirname(manifest || config),
    installDir = lock ? dirname(lock) : dirname(root);
  const manager = lock.endsWith(".yaml") ? "pnpm" : "npm";
  if (lock) {
    read(lock);
    const pkg = join(installDir, "package.json");
    if (!files[pkg]) throw Error("Missing package.json beside the lockfile.");
    const declared = packageInfo(pkg).packageManager;
    if (declared && !declared.startsWith(manager + "@"))
      throw Error("Package manager and lockfile disagree.");
  }
  for (const name of [
    ".npmrc",
    ".pnpmfile.cjs",
    "pnpmfile.cjs",
    "pnpm-workspace.yaml",
  ]) {
    const path = join(installDir, name);
    if (existsSync(path)) {
      if (name !== "pnpm-workspace.yaml")
        throw Error(
          "Custom package manager configuration is not supported for safe setup.",
        );
      read(path);
    }
  }
  // Keep fallback packages above the checkout so locked suite dependencies take precedence.
  const managed = [
    "install", "--prefix", dirname(root), "--no-save", "--package-lock=false", "--ignore-scripts",
    lock ? `playwright-core@${pin}` : `@playwright/test@${pin}`,
    ...Object.entries(axePackages).map(([name, version]) => `${name}@${version}`),
  ];
  const install = !lock ? managed : manager === "npm"
    ? ["ci", "--ignore-scripts"]
    : ["install", "--frozen-lockfile", "--ignore-pnpmfile", "--ignore-scripts"];
  const projectBlock = source.match(/\bprojects\s*:\s*\[([\s\S]*)/)?.[1] ?? "";
  const projects = [
    ...projectBlock.matchAll(/\bname\s*:\s*['"]([^'"]+)['"]/g),
  ].map((m) => m[1]);
  if (typeof project !== "string" || !/^[-\w .()]{0,100}$/.test(project))
    throw Error("Enter one exact Playwright project name.");
  const approval = digest(
    JSON.stringify([files, install, managed, project, work.repo, cwd]),
  );
  const modules = join(installDir, "node_modules");
  const args = [
    "test",
    "--config",
    config,
    "--no-deps",
    "--retries=0",
    "--trace=off",
    "--pass-with-no-tests",
    ...(project ? ["--project=" + project] : []),
    "^" + file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
  ];
  return {
    cwd,
    installDir,
    managed,
    manager,
    install,
    config,
    lock,
    approval,
    projects,
    project,
    args,
    modules,
  };
}

// Never persist titles, output or errors. AC numbers refer to the ticket's ordered criteria.
const reporter = `module.exports=class {
 onBegin(config,suite){this.tests=suite.allTests();this.hooks=!!(config.globalSetup||config.globalTeardown||config.webServer);this.projects=config.projects.map(p=>({name:p.name,browser:p.use.browserName||p.use.defaultBrowserType||'chromium'}))}
 onTestEnd(test,result){if(result.errors.some(e=>/Executable doesn't exist|browserType.launch:.*not found/.test(e.message)))this.missing=true}
 onError(error){this.error=true;if(process.argv.includes('--list'))console.error(error.stack||error.message)}
 onEnd(result){const counts={passed:0,failed:0,skipped:0};for(const t of this.tests||[]){const status=t.results.at(-1)?.status;if(status)counts[status==='passed'||status==='skipped'?status:'failed']++}
 const cases=(this.tests||[]).map(t=>{const r=t.results.at(-1);return [t.location.file,r?.status,[...t.title.matchAll(/\\bAC[ #:-]*(\\d+)\\b/gi)].map(m=>Number(m[1])),r?.attachments.find(a=>a.name==='trace')?.path]});
 require('node:fs').writeFileSync(3,JSON.stringify({cases,counts,total:this.tests?.length,projects:this.projects,error:this.error,missing:this.missing,hooks:this.hooks}))}
}`;
function discoveryFailure(
  text: string,
  config: string,
  draft: string,
  project: string,
  reported: boolean,
) {
  const file = [config, draft].find((path) => text.includes(path + ":"));
  const location =
    file && text.split(file + ":")[1].match(/^\d+(?::\d+)?/)?.[0];
  const where = file
    ? basename(file) + (location ? ":" + location : "")
    : reported
      ? "draft collection"
      : "config loading";
  const missing = text.match(
    /Cannot find (?:module|package) ['"]([@\w./-]{1,120})['"]/i,
  )?.[1];
  let reason = reported
    ? "Check top-level code and imported fixtures."
    : "Check the Playwright config and its imports.";
  if (missing) {
    const source = [config, draft].some(
      (path) =>
        readFileSync(path, "utf8").includes(`'${missing}'`) ||
        readFileSync(path, "utf8").includes(`"${missing}"`),
    );
    reason = `Missing import${source ? " " + missing : ""}. Check the suite dependencies and relative paths.`;
  } else if (/Project\(s\).*not found/i.test(text))
    reason = `Project “${project}” not found. Select the exact name under Runtime details.`;
  else if (/BASE_URL/.test(text))
    reason =
      "BASE_URL is only available during execution. Defer URL validation until the test runs.";
  else if (/SyntaxError|Unexpected token/.test(text))
    reason = "Syntax error. Check the indicated file.";
  else if (
    /did not expect test|Requiring @playwright\/test second time/i.test(text)
  )
    reason =
      "Check for duplicate Playwright installations or tests imported by the config.";
  else if (/ReferenceError|TypeError/.test(text))
    reason =
      "A JavaScript error occurred while loading the suite. Check top-level initialization.";
  return `Discovery failed (${where}): ${reason}`;
}
async function invoke(
  command: string,
  args: string[],
  cwd: string,
  signal: AbortSignal,
  extra: Record<string, string> = {},
) {
  signal.throwIfAborted();
  const discovery = args.includes("--list");
  return new Promise<{
    code: number | null;
    report: string;
    diagnostic: string;
  }>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      detached: true,
      stdio: ["ignore", "ignore", discovery ? "pipe" : "ignore", "pipe"],
      env: {
        HOME: process.env.HOME,
        PATH: process.env.PATH,
        PLAYWRIGHT_BROWSERS_PATH:
          process.env.PLAYWRIGHT_BROWSERS_PATH ||
          process.env.RELAY_BROWSER_CACHE,
        ...extra,
      },
    });
    let diagnostic = "";
    child.stderr?.on("data", (chunk) => {
      if (diagnostic.length < 16384)
        diagnostic += chunk.toString().slice(0, 16384 - diagnostic.length);
    });
    let report = "";
    child.stdio[3]?.on("data", (chunk) => {
      if (report.length < 4000000) report += chunk;
    });
    const stop = () => {
      if (child.pid)
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {}
    };
    const timer = setTimeout(stop, 600000);
    signal.addEventListener("abort", stop, { once: true });
    child
      .on("error", () =>
        reject(
          Error(
            `Cannot start ${command}. Check that it is installed on Relay’s PATH and restart Relay.`,
          ),
        ),
      )
      .once("close", (code) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", stop);
        resolve({ code, report, diagnostic });
      });
  });
}

export type Vault = Pick<
  typeof import("electron").safeStorage,
  | "encryptString"
  | "decryptString"
  | "isEncryptionAvailable"
  | "getSelectedStorageBackend"
>;
function sharedScope(scope: string) {
  return JSON.stringify([JSON.parse(scope)[0], null]);
}
export function qaRuntime(db: DatabaseSync, vault?: Vault) {
  function secure() {
    if (
      !vault?.isEncryptionAvailable() ||
      (process.platform === "linux" &&
        vault.getSelectedStorageBackend() === "basic_text")
    )
      throw Error("Unlock OS credential storage or use an existing .env file.");
    return vault;
  }
  db.exec(`CREATE TABLE IF NOT EXISTS qa_accounts(scope TEXT,role TEXT,ref TEXT,PRIMARY KEY(scope,role));
 CREATE TABLE IF NOT EXISTS qa_setup(config TEXT PRIMARY KEY,approval TEXT,project TEXT,version TEXT)`);
  const active = new Map<string, AbortController>();
  function accounts(scope: string): Account[] {
    const roles = new Map<string, Account>();
    for (const row of db
      .prepare(
        "SELECT scope,ref FROM qa_accounts WHERE scope IN (?,?) ORDER BY scope=?",
      )
      .all(sharedScope(scope), scope, scope)) {
      const { role, username, password, file } = JSON.parse(String(row.ref));
      roles.set(role, {
        role,
        username,
        password,
        file,
        shared: row.scope !== scope,
      });
    }
    return [...roles.values()];
  }
  function resolveLogin(ref: Account, scope: string, work: Workspace) {
    if (ref.file) return credentials(ref, work);
    const store = secure();
    const row = db
      .prepare("SELECT ref FROM qa_accounts WHERE scope=? AND role=?")
      .get(ref.shared ? sharedScope(scope) : scope, ref.role);
    try {
      const saved = JSON.parse(String(row?.ref));
      if (saved.username !== ref.username || saved.password !== ref.password)
        throw Error();
      const [login, secret] = JSON.parse(
        store.decryptString(Buffer.from(saved.encrypted, "base64")),
      );
      return { [ref.username]: login, [ref.password]: secret };
    } catch {
      throw Error("Cannot unlock this account. Save the login again.");
    }
  }
  function saveAccount(scope: string, account: AccountInput) {
    const { role, username, password, file, login, secret, shared } = account;
    if (
      typeof role !== "string" ||
      !/^\w[\w -]{0,49}$/.test(role) ||
      username === password ||
      ![username, password].every(
        (n) =>
          typeof n === "string" &&
          /^[A-Za-z_][A-Za-z_0-9]{0,99}$/.test(n) &&
          !/^(BASE_URL|HOME|PATH|TMPDIR|NODE.*|PLAYWRIGHT.*|PW_.*|ELECTRON.*|DYLD_.*|LD_.*|__proto__|constructor)$/i.test(
            n,
          ),
      )
    )
      throw Error("Enter a role and two distinct application variable names.");
    if (shared !== undefined && typeof shared !== "boolean")
      throw Error("Invalid account scope.");
    const ref = { role, username, password, file };
    let encrypted: string | undefined;
    if (file !== undefined) credentials(ref);
    else {
      if (
        ![login, secret].every(
          (v) =>
            typeof v === "string" &&
            v.length > 0 &&
            v.length <= 4096 &&
            !v.includes("\0"),
        )
      )
        throw Error("Enter both login values.");
      const store = secure();
      try {
        encrypted = store
          .encryptString(JSON.stringify([login, secret]))
          .toString("base64");
      } catch {
        throw Error(
          "Could not encrypt the account. Unlock OS credential storage and retry.",
        );
      }
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      if (shared === true)
        db.prepare("DELETE FROM qa_accounts WHERE scope=? AND role=?").run(
          scope,
          role,
        );
      db.prepare("INSERT OR REPLACE INTO qa_accounts VALUES(?,?,?)").run(
        shared === true ? sharedScope(scope) : scope,
        role,
        JSON.stringify({ ...ref, encrypted }),
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS qa_runs(id TEXT PRIMARY KEY, directory TEXT, evidence TEXT);
  UPDATE qa_runs SET evidence=json_set(evidence,'$.status','infrastructure') WHERE json_extract(evidence,'$.status')='running'`);
  function history(dir: string): Evidence[] {
    return db
      .prepare(
        "SELECT evidence FROM qa_runs WHERE directory=? ORDER BY rowid DESC",
      )
      .all(dir)
      .map((row) => JSON.parse(String(row.evidence)));
  }
  async function request(
    work: Workspace,
    scope: string,
    target: string,
    input: QARequest,
    recheck: () => Promise<void>,
    ticket = 0,
    environment = scope,
  ) {
    if (
      !input ||
      !["inspect", "approve", "discover", "run", "suite"].includes(input.op)
    )
      throw Error("Invalid draft request.");
    const { op } = input;
    if (active.has(work.directory))
      throw Error("Wait for this worktree’s current check to finish.");
    const controller = new AbortController();
    active.set(work.directory, controller);
    let record: Evidence | undefined;
    const save = (r: Evidence) =>
      db
        .prepare(
          "INSERT INTO qa_runs VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET evidence=excluded.evidence",
        )
        .run(r.id, work.directory, JSON.stringify(r));
    try {
      const refs = accounts(scope);
      const specs = await availableSpecs(work);
      const spec = input.spec ?? specs[0];
      if (!spec || !specs.includes(spec))
        throw Error(
          "Refresh drafts after saving an unpublished .spec or .test file.",
        );
      let initial;
      try {
        initial = resolveSuite(work, spec, "");
      } catch (e) {
        if (op !== "inspect") throw e;
        return {
          specs,
          spec,
          accounts: refs,
          approval: "",
          config: "",
          lock: "",
          cwd: "",
          installDir: "",
          commands: [] as string[],
          project: "",
          projects: [] as string[],
          ready: false,
          version: "",
          message: e instanceof Error ? e.message : "Check suite setup.",
        };
      }
      const saved = db
        .prepare("SELECT * FROM qa_setup WHERE config=?")
        .get(initial.config);
      const project =
        input.project ?? String(saved?.project ?? initial.projects[0] ?? "");
      const suite = project ? resolveSuite(work, spec, project) : initial;
      const {
        approval,
        config,
        lock,
        manager,
        install,
        installDir,
        cwd,
        args,
        modules,
        projects,
      } = suite;
      let cli = "";
      function version() {
        try {
          for (const [name, expected] of Object.entries(axePackages)) {
            const pkg = join(dirname(work.directory), 'node_modules', name, 'package.json');
            if (JSON.parse(readFileSync(pkg, 'utf8')).version !== expected) return '';
          }
          const pkg = createRequire(config).resolve(
            "@playwright/test/package.json",
          );
          if (
            createRequire(join(work.directory, spec)).resolve(
              "@playwright/test/package.json",
            ) !== pkg
          )
            return "";
          cli = realpathSync(join(dirname(pkg), "cli.js"));
          if (
            !cli.startsWith(modules + "/") &&
            !(lock && cli.startsWith(join(cwd, "node_modules") + "/"))
          )
            return "";
          const value = JSON.parse(
            readFileSync(join(dirname(cli), "package.json"), "utf8"),
          ).version;
          return typeof value === "string" &&
            /^\d+\.\d+\.\d+$/.test(value) &&
            (lock || value === pin)
            ? value
            : "";
        } catch {
          return "";
        }
      }
      let installed = version(),
        ready =
          !!installed &&
          saved?.approval === approval &&
          installed === saved.version;
      const commands = [
        `${manager} ${install.join(" ")}`,
        ...(lock ? [`npm ${suite.managed.join(' ')}`] : []),
        "playwright install <project browser>",
        `playwright ${args.join(" ")} [--list]`,
      ];
      const view = (message: string) => ({
        specs,
        spec,
        accounts: refs,
        approval,
        config,
        lock,
        cwd,
        installDir,
        commands,
        project,
        projects,
        ready,
        version: installed || (lock ? "Not installed" : pin),
        message,
      });
      if (op === "inspect")
        return view(
          ready
            ? "Ready"
            : `Relay will install dependencies with ${manager} and prepare the browser before testing.`,
        );
      if (input.approval !== approval || input.spec !== spec)
        throw Error("Setup changed. Refresh drafts and review the setup.");
      const executing = op === "run" || op === "suite";
      if (op === "suite") args.pop();
      if (executing) {
        record = {
          id: randomUUID(),
          ticket,
          environment,
          target,
          branch: work.branch,
          head: work.base,
          tree: "",
          spec:
            op === "suite"
              ? "Suite: " + relative(work.directory, config)
              : spec,
          project,
          started: Date.now(),
          duration: 0,
          status: "running",
          results: [],
          traces: [],
        };
        save(record);
      }
      const setup = !ready || op === "approve";
      const signal = controller.signal;
      if (setup) {
        const parent = dirname(work.directory);
        if ([modules,join(parent,'node_modules')].some(dir=>lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()))
          throw Error("Unexpected node_modules link.");
        const { code } = await invoke(manager, install, installDir, signal);
        if (code !== 0)
          throw Error(
            `${manager} ${install[0]} ${code === null ? "was interrupted" : `failed (exit ${code})`}. Check ${lock ? "the frozen lockfile and " : ""}registry access in ${installDir}.`,
          );
        if (lock && (await invoke('npm',suite.managed,parent,signal)).code !== 0)
          throw Error('Unable to install Relay’s accessibility packages. Check npm registry access and retry.');
        installed = version();
        if (!installed)
          throw Error(
            `${manager} finished, but the config and draft cannot resolve the same @playwright/test CLI. Check the suite dependency and any conflicting node_modules in ${cwd}.`,
          );
      }
      const temp = mkdtempSync(join(tmpdir(), "relay-run-"));
      try {
        const path = join(temp, "summary.cjs");
        writeFileSync(path, reporter);
        const run = async (list: boolean, env?: Record<string, string>) => {
          if (
            resolveSuite(work, spec, project).approval !== approval ||
            version() !== installed
          )
            throw Error("Setup changed. Refresh and approve again.");
          const result = await invoke(
            "node",
            [
              cli,
              ...args,
              "--output",
              join(temp, "results"),
              "--reporter",
              path,
              ...(list ? ["--list"] : []),
            ],
            cwd,
            signal,
            env,
          );
          let data;
          try {
            data = JSON.parse(result.report);
          } catch {}
          if (data?.missing)
            throw Error(
              "Browser missing. Reinstall the approved runtime and retry.",
            );
          if (data?.hooks)
            throw Error(
              "Use a draft config without global setup, teardown or web server scripts.",
            );
          if (
            !data ||
            data.error ||
            !Number.isSafeInteger(data.total) ||
            (result.code !== 0 && (list || !data.counts?.failed))
          )
            throw Error(
              list
                ? discoveryFailure(
                    result.diagnostic,
                    config,
                    draftPath,
                    project,
                    !!data,
                  )
                : "Execution error. Check the account, browser installation and suite setup.",
            );
          return data;
        };
        const draftPath = join(work.directory, spec);
        const draft = digest(readFileSync(draftPath, "utf8"));
        const list = await run(true);
        const selected = list.projects.filter(
          (p: { name: string }) => !project || p.name === project,
        );
        if (selected.length !== 1)
          throw Error("Select one exact project name and review setup again.");
        if (setup) {
          const browser = selected[0].browser;
          if (
            !["chromium", "firefox", "webkit"].includes(browser) ||
            (await invoke("node", [cli, "install", browser], cwd, signal))
              .code !== 0
          )
            throw Error(
              "Setup failed. Check browser download access and retry.",
            );
          db.prepare("INSERT OR REPLACE INTO qa_setup VALUES(?,?,?,?)").run(
            config,
            approval,
            project,
            installed,
          );
          ready = true;
        }
        if (!list.total) {
          if (record) record.status = "untested";
          return view(
            "No matching tests. Check project, testDir and testMatch.",
          );
        }
        if (!record)
          return view(`Discovered ${list.total} tests. Not executed.`);
        const ref = refs.find((r) => r.role === input.role);
        if (!ref && input.role)
          throw Error(
            "Account unavailable. Refresh drafts or check Applications → Test accounts.",
          );
        await recheck();
        if (
          !(await availableSpecs(work)).includes(spec) ||
          realpathSync(draftPath) !== draftPath ||
          digest(readFileSync(draftPath, "utf8")) !== draft
        )
          throw Error("Draft changed. Refresh drafts.");
        Object.assign(record, await snapshot(work));
        save(record);
        if (!ref && work.artifacts)
          args[args.indexOf("--trace=off")] = "--trace=retain-on-failure";
        const result = await run(false, {
          ...(ref ? resolveLogin(ref, scope, work) : {}),
          BASE_URL: target,
        });
        const { passed, failed, skipped } = result.counts;
        if (
          ![passed, failed, skipped].every(Number.isSafeInteger) ||
          passed + failed + skipped !== list.total
        )
          throw Error(
            "Test selection changed or execution incomplete. Refresh drafts.",
          );
        for (const [path, status, criteria, trace] of result.cases) {
          const file = relative(work.directory, path);
          if (
            !specs.includes(file) ||
            !Array.isArray(criteria) ||
            !criteria.every(Number.isSafeInteger) ||
            !["passed", "failed", "timedOut", "skipped"].includes(status)
          )
            throw Error("Unexpected test result. Check the selected suite.");
          record.results.push({ file, status, criteria });
          if (
            trace &&
            !ref &&
            work.artifacts &&
            realpathSync(trace).startsWith(realpathSync(temp) + "/") &&
            lstatSync(trace).isFile()
          ) {
            const dest = join(
              work.artifacts,
              `${record.id}-${record.traces.length}.zip`,
            );
            copyFileSync(trace, dest, constants.COPYFILE_EXCL);
            record.traces.push(dest);
          }
        }
        record.status = failed ? "failed" : passed ? "passed" : "untested";
        return view(`${passed} passed, ${failed} failed, ${skipped} skipped.`);
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    } finally {
      active.delete(work.directory);
      if (record) {
        record.duration = Date.now() - record.started;
        if (controller.signal.aborted) record.status = "cancelled";
        else if (record.status === "running") record.status = "infrastructure";
        save(record);
        if (record.status === "cancelled") throw Error("Run cancelled.");
      }
    }
  }
  return {
    request,
    history,
    cancel: (dir: string) => active.get(dir)?.abort(),
    accounts,
    resolveLogin,
    saveAccount,
    busy: (dir: string) => active.has(dir),
    stop: () => {
      for (const c of active.values()) c.abort();
    },
  };
}
export type QAView = Awaited<
  ReturnType<ReturnType<typeof qaRuntime>["request"]>
>;
