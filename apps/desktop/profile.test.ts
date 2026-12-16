import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { openProfiles } from "./profile.ts";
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
