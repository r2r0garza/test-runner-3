import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { openProfiles, type LiveTicket } from "./profile.ts";
import { defaults } from "./config.ts";
test("a fresh database migrates once and remembers the selected profile after reopening", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, "relay.sqlite");
  const db = openProfiles(path);
  assert.equal(db.request(true, "get", []), "Demo");
  db.request(true, "set", ["Live"]);
  db.close();
  const reopened = openProfiles(path);
  assert.equal(reopened.request(true, "get", []), "Live");
  reopened.close();
});
test("legacy application records load as ADO project URLs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, "relay.sqlite");
  let db = openProfiles(path);
  const current = {
    id: "old-app", team: "Team", name: "Old App", dev: "https://dev.example.com", test: "https://test.example.com",
    ado: "https://dev.azure.com/org/project", owner: "Custom.QAOwner", front: "https://github.com/org/web",
    back: "https://github.com/org/api", qa: "https://github.com/org/qa", defaultQA: "https://github.com/org/qa",
    tags: [], states: ["Ready", "UAT"], match: "any", fields: [],
  };
  db.request(true, "application", ["Live", current]);
  db.close();
  const raw = new DatabaseSync(path);
  const legacy = { ...current, organization: "r2r0garza", project: "Larkspur" } as Record<string, unknown>;
  delete legacy.ado;
  raw.prepare("UPDATE applications SET settings=? WHERE id=?").run(JSON.stringify(legacy), "old-app");
  raw.close();
  db = openProfiles(path);
  db.request(true, "set", ["Live"]);
  const row = db.request(true, "config", ["Live"]) as { apps: { ado: string }[] };
  assert.equal(row.apps[0].ado, "https://dev.azure.com/r2r0garza/Larkspur");
  db.close();
});
test('accounts are available before ticket refresh and isolated by application', () => {
  const store = openProfiles(':memory:', {
    isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: s => Buffer.from(s).reverse(), decryptString: b => Buffer.from(b).reverse().toString(),
  });
  try {
    const app = {team:'Team',name:'QA',dev:'https://dev.example.com',test:'https://test.example.com',ado:'https://dev.azure.com/org/project',owner:'Custom.QAOwner',front:'https://github.com/org/web',back:'https://github.com/org/api',qa:'https://github.com/org/qa',defaultQA:'https://github.com/org/qa',tags:[],states:['Ready','UAT'],match:'any',fields:[]};
    for(const id of ['one','two'])store.request(true,'application',['Live',{...app,id}]);
    const read=(id:string,env:number)=>store.request(true,'testAccounts',[id,env]);
    assert.throws(()=>read('one',0));
    store.request(true,'set',['Live']);
    assert.throws(()=>read('missing',0));
    const account={role:'Producer',username:'QA_USER',password:'QA_PASS',shared:true,login:'demo',secret:'private'};
    const saved=store.request(true,'testAccounts',['one',0,account]);
    assert.doesNotMatch(JSON.stringify(saved),/private|demo|encrypted/);
    assert.deepEqual(read('one',1),saved);
    assert.deepEqual(read('two',0),[]);
    store.request(true,'testAccounts',['one',1,{...account,shared:false,username:'TEST_USER'}]);
    assert.deepEqual(read('one',0),saved);
    assert.match(JSON.stringify(read('one',1)),/TEST_USER/);
  } finally {store.close()}
});
test("IPC rejects untrusted, unknown and malformed requests without writing", () => {
  const db = openProfiles(":memory:");
  const request = db.request;
  for (const args of [[], [null], [{}], ["live"], ["Live", 1]])
    assert.throws(() => request(true, "set", args));
  assert.throws(() => request(false, "set", ["Live"]));
  assert.throws(() => request(true, "get", [1]));
  assert.throws(() => request(true, "delete", []));
  assert.throws(() => request(true, "prepareWorkspace", ["unknown"]));
  assert.throws(() => request(false, "prepareWorkspace", ["unknown"]));
  for (const action of ["startAgent", "activity", "cancelAgent"]) {
    assert.throws(() => request(false, action, ["unknown"]));
    assert.throws(() => request(true, action, ["unknown"]));
  }
  assert.equal(request(true, "get", []), "Demo");
  db.close();
});

test('dev attempts survive refresh and reopening without replacing the original session or thread', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'relay-dev-attempt-'));
  const path = join(dir, 'relay.sqlite');
  const originalPath = process.env.PATH;
  process.env.PATH = `${dir}:${originalPath}`;
  let store = openProfiles(path, undefined, true);
  t.after(() => {
    store.close();
    process.env.PATH = originalPath;
    rmSync(dir, { recursive: true });
  });
  writeFileSync(join(dir, 'az'), `#!/bin/sh
if [ "$2" = query ]; then echo '[{"id":18}]'; else
  echo '{"id":18,"fields":{"System.State":"Ready","System.Title":"Fixture","System.StateChangeDate":"2026-12-01"}}'
fi
`, { mode: 0o755 });
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "[[]]"\n', { mode: 0o755 });
  const app = store.request(true, 'application', ['Live', {
    id: 'attempt-fixture', team: 'QA', name: 'QA', dev: 'https://dev.example.com', test: 'https://test.example.com',
    ado: 'https://dev.azure.com/org/project', owner: 'Custom.QAOwner', front: 'https://github.com/org/web',
    back: 'https://github.com/org/api', qa: 'https://github.com/org/qa', defaultQA: 'https://github.com/org/qa',
    tags: [], states: ['Ready', 'UAT'], match: 'any', fields: [],
  }]);
  store.request(true, 'set', ['Live']);
  const refresh = async () => (await store.request(true, 'refresh', [app, { ...defaults, scope: 0 }]) as { tickets: LiveTicket[] }).tickets[0];
  const { jobId } = await refresh();
  const create = (id: string) => store.request(true, 'createDevAttempt', [id]);
  assert.throws(() => store.request(false, 'createDevAttempt', [jobId]), /Untrusted/);
  assert.throws(() => create(jobId), /Stop the current session/);
  const raw = new DatabaseSync(path);
  try {
    const workspace = { directory: join(dir, 'original') };
    const session = { status: 'review', files: ['original.spec.ts'] };
    raw.prepare('INSERT INTO workspaces VALUES (?,?)').run(jobId, JSON.stringify(workspace));
    raw.prepare('INSERT INTO agent_sessions VALUES (?,?)').run(jobId, JSON.stringify(session));
    raw.prepare('INSERT INTO agent_threads VALUES (?,?,?)').run(jobId, 'codex', 'old-thread');
    const first = create(jobId);
    const second = create(jobId);
    assert.notEqual(first, second);
    assert.deepEqual(store.request(true, 'activity', [jobId]), session);
    assert.equal(store.request(true, 'activity', [first]), undefined);
    assert.deepEqual(raw.prepare('SELECT thread FROM agent_threads WHERE id=?').get(jobId)?.thread, 'old-thread');
    assert.equal(raw.prepare('SELECT thread FROM agent_threads WHERE id=?').get(String(first)), undefined);
    store.close();
    store = openProfiles(path, undefined, true);
    const ticket = await refresh();
    assert.deepEqual(ticket.workspace, workspace);
    assert.deepEqual(ticket.attempts, [{ jobId: first, workspace: undefined }, { jobId: second, workspace: undefined }]);
    store.close();
    store = openProfiles(path);
    assert.equal((await refresh()).attempts, undefined);
    assert.throws(() => create(jobId), /Invalid profile request/);
  } finally { raw.close(); }
});
