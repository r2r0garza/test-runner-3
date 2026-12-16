import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  mkdtempSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as wait } from "node:timers/promises";
import { agents, providers } from "./agents.ts";
import {browserSession} from './studio.ts';
import { executable } from "./tools.ts";
import type { Ticket } from "./integrations.ts";
const ticket = {
  id: 42,
  title: "Check login",
  description: "Login form",
  acceptanceCriteria: "Submit is visible",
  pullRequests: [],
} as unknown as Ticket;
function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "relay-"))),
    db = new DatabaseSync(":memory:");
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  function workspace(name: string) {
    const directory = join(root, name),
      artifacts = join(root, name + "-artifacts");
    mkdirSync(directory);
    mkdirSync(artifacts);
    writeFileSync(join(directory, ".env"), "private");
    return {
      directory,
      artifacts,
      repo: "qa",
      branch: "test",
      base: "",
      sources: [],
    };
  }
  return { root, db, workspace };
}
const skip = process.platform !== "darwin";
test('fresh Codex thread receives the existing unpublished spec and can leave it unchanged', {skip}, async t => {
  const {root,db,workspace}=fixture(t), work=workspace('qa');
  execFileSync('git',['init','-q'],{cwd:work.directory});
  work.base='HEAD';
  writeFileSync(join(work.directory,'notes-producer.spec.ts'),'prior draft');
  writeFileSync(join(root,'codex'),`#!/bin/sh
if [ "$1" = --help ]; then echo exec; exit; fi
if [ "$2" = --help ]; then echo 'resume --json'; exit; fi
cat > ../prompt
case "$*" in *'resume stale'*) echo 'Error: thread/resume: incompatible thread' >&2; exit 1;; esac
echo '{"type":"turn.completed"}'
`,{mode:0o755});
  const runner=agents(db,root);
  db.prepare('INSERT INTO agent_threads VALUES(?,?,?)').run('notes','codex','stale');
  const result=await runner.start('notes',2,'',ticket,async()=>work,1);
  assert.equal(result.status,'review');
  assert.deepEqual(result.files,['notes-producer.spec.ts']);
  const context=readFileSync(join(root,'prompt'),'utf8');
  assert.match(context,/avoid duplicate specs.*notes-producer\.spec\.ts/);
  assert.doesNotMatch(context,/prior draft|\.env/);
  assert.equal(readFileSync(join(work.directory,'notes-producer.spec.ts'),'utf8'),'prior draft');
});
test('Codex recovers rejected resumes but not configuration, permission or mid-turn failures', {skip}, async t => {
  const {root,db,workspace}=fixture(t), work=workspace('qa');
  writeFileSync(join(root,'codex'),`#!/bin/sh
if [ "$1" = --help ]; then echo 'exec mcp'; exit; fi
if [ "$2" = --help ]; then echo 'resume --json'; exit; fi
cat >/dev/null
case "$*" in
  *'resume gone'*) echo 'Error: thread/resume: thread/resume failed: no rollout found for thread id gone (code -32600)' >&2; exit 1;;
  *'resume stale'*) echo 'Error: thread/resume: thread/resume failed: incompatible thread' >&2; exit 1;;
  *'resume denied'*) echo 'Error: thread/resume: permission denied' >&2; exit 1;;
  *'resume active'*) echo '{"type":"turn.started"}'; echo 'Error: thread/resume: incompatible thread' >&2; exit 1;;
  *'resume saved'*) echo 'Error: failed to load bootstrap configuration private-detail' >&2; exit 1;;
esac
echo '{"type":"thread.started","thread_id":"saved"}'
echo draft >> notes.spec.ts
echo '{"type":"turn.completed"}'
`,{mode:0o755});
  const runner=agents(db,root);
  db.prepare('INSERT INTO agent_threads VALUES(?,?,?)').run('notes','codex','gone');
  const run=()=>runner.start('notes',2,'',ticket,async()=>work,1,criteria=>browserSession({criteria,url:'https://relay.example/',sample:['Login','Submit','Done','Test']}));
  const recovered=await run();
  assert.equal(recovered.status,'review');
  assert.match(JSON.stringify(recovered.events),/new conversation/);
  const rejected=await run();
  assert.equal(rejected.status,'failed');
  assert.match(rejected.events.at(-1)!.text,/configuration/);
  assert.doesNotMatch(JSON.stringify(rejected),/private-detail/);
  for (const thread of ['stale','denied','active']) {
    db.prepare('UPDATE agent_threads SET thread=? WHERE id=?').run(thread,'notes');
    const result = await run();
    assert.equal(result.status,thread==='stale'?'review':'failed');
    assert.equal(result.events.some(e=>e.text.includes('new conversation')),thread==='stale');
  }
});
test('resumed Codex scopes Relay approvals and keeps an unverified draft after a blocked snapshot', {skip}, async t => {
  const {root,db,workspace}=fixture(t), work=workspace('qa');
  writeFileSync(join(root,'codex'),`#!/bin/sh
if [ "$1" = --help ]; then echo 'exec mcp'; exit; fi
if [ "$2" = --help ]; then echo 'resume --json'; exit; fi
cat >/dev/null
printf '%s\\n' "$@" > ../args
printf '%s\\n' '{"type":"thread.started","thread_id":"test-thread"}' '{"type":"item.completed","item":{"type":"mcp_tool_call","server":"relay","tool":"snapshot","status":"failed","error":{"message":"interactive approval unavailable"},"arguments":{"secret":"private-input"}}}' '{"type":"turn.completed"}'
echo draft >> notes.spec.ts
`,{mode:0o755});
  const runner=agents(db,root);
  const run=()=>runner.start('notes',2,'',ticket,async()=>work,1,criteria=>browserSession({criteria,url:'https://relay.example/',sample:['Login','Submit','Done','Test']}));
  await run();
  const result=await run();
  const args=readFileSync(join(root,'args'),'utf8');
  assert.match(args,/resume\ntest-thread/);
  assert.match(args,/mcp_servers\.relay\.tools\.snapshot\.approval_mode="approve"/);
  assert.match(args,/--sandbox\nworkspace-write/);
  assert.doesNotMatch(args,/approval_policy|bypass/);
  assert.equal(result.status,'review');
  assert.match(result.events.at(-1)!.text,/verification is incomplete/);
  assert.match(JSON.stringify(result.events),/snapshot: approval unavailable/);
  assert.doesNotMatch(JSON.stringify(result.events),/private-input/);
});
test('manual login suspends the CLI until resume and passes variable names only', {skip,timeout:15000}, async t=>{
  const {root,db,workspace}=fixture(t), work=workspace('qa');
  writeFileSync(join(root,'claude'),`#!/bin/sh
if [ "$1" = --help ]; then echo '-p --mcp-config'; exit; fi
sleep .2
cat > prompt.txt
echo draft > login.spec.ts
`,{mode:0o755});
  let page:ReturnType<typeof browserSession>|undefined;
  const runner=agents(db,root);
  t.after(()=>runner.stop());
  const run=runner.start('login',0,'',ticket,async()=>work,1,criteria=>page=browserSession({criteria,url:'https://relay.example/',sample:['Login','Submit','Done','Test']}),{username:'APP_USER',password:'APP_PASS'});
  for(let i=0;i<100&&!runner.read('login')?.events.some(e=>e.text.startsWith('Paused'));i++)await wait(50);
  assert.ok(page);
  await wait(400);
  assert.equal(runner.read('login')?.status,'running');
  assert.equal(existsSync(join(work.directory,'prompt.txt')),false);
  await page.call({op:'resume'});
  assert.equal((await run).status,'review');
  assert.match(readFileSync(join(work.directory,'prompt.txt'),'utf8'),/login helper.*process.env.APP_USER.*process.env.APP_PASS/);
});
test(
  "native CLI: parallel isolation, partial output, resume, auth, approvals, process tree and timeout",
  { skip },
  async (t) => {
    const { root, db, workspace } = fixture(t);
    const a = workspace("a"),
      b = workspace("b");
    execFileSync("clang", ["-x", "c", "-", "-o", join(root, "claude")], {
      input: String.raw`
 #include <stdio.h>
 #include <stdlib.h>
 #include <string.h>
 #include <unistd.h>
 int main(int n,char **v){
 if(!strcmp(v[1],"--help")){puts("-p --setting-sources --disable-slash-commands --disallowedTools --tools --strict-mcp-config --permission-mode --resume --model stream-json");return 0;}
 char s[8192]={0};fread(s,1,sizeof(s)-1,stdin);
 if(!strstr(s,"Submit is visible")||!strstr(s,"fixtures"))return 2;
 char cwd[4096];if(!getcwd(cwd,sizeof(cwd))||strcmp(strrchr(cwd,'/'),strstr(s,"second")?"/b":"/a"))return 3;
 for(int i=1;i<n;i++)if(strstr(v[i],"permission")||strstr(v[i],"tools")||strstr(v[i],"sandbox"))return 5;
 puts("WARNING: codex exec immediately rejects approval requests it receives.");
 puts("{\"type\":\"error\",\"message\":\"Reconnecting... 2/5\"}");
 if(strstr(s,"auth")){fprintf(stderr,"Unauthorized token=private");return 4;}
 if(strstr(s,"blocked")){puts("client approval request failed");puts("{\"type\":\"turn.completed\"}");return 0;}
 if(strstr(s,"partial")){
 puts("client approval request failed");
 puts("{\"type\":\"item.completed\",\"item\":{\"type\":\"command_execution\",\"status\":\"failed\",\"command\":\"sensitive-command\",\"aggregated_output\":\"sensitive-output\"}}");
 puts(strstr(s,"fatal")?"{\"type\":\"turn.failed\"}":"{\"type\":\"turn.completed\"}");
 return !fopen("notes.spec.ts","w");}
 if(strstr(s,"claude-result")){
 puts("{\"type\":\"system\",\"subtype\":\"hook_response\",\"output\":\"private-hook\"}");
 puts("{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"thinking\",\"signature\":\"private-signature\"},{\"type\":\"text\",\"text\":\"Checking fixtures\"},{\"type\":\"tool_use\",\"name\":\"Read\",\"input\":\"private-file\"}]}}");
 puts("{\"type\":\"user\",\"tool_use_result\":\"private-source\"}");
 puts("{\"type\":\"system\",\"subtype\":\"permission_denied\",\"tool_name\":\"Bash\",\"decision_reason_type\":\"subcommandResults\"}");
 puts("{\"type\":\"result\",\"subtype\":\"success\",\"permission_denials\":[{\"tool_name\":\"Bash\",\"tool_input\":\"sensitive-command\"}]}");
 return !fopen("login.spec.ts","w");}
 if(strstr(s,"unchanged"))return 0;
 if(strstr(s,"approve")){puts("requires approval");return 0;}
 if(strstr(s,"slow")){if(!fork()){sleep(2);fopen("late","w");return 0;}puts("waiting");fflush(stdout);sleep(5);}
 for(int i=1;i<n;i++)puts(v[i]);
 printf("token=pri");fflush(stdout);usleep(20000);puts("vate");
 puts("{\"session_id\":\"abc123\"}");return !fopen("draft.ts","w");}`,
    });
    const make = (timeout = 5000) => agents(db, root, timeout);
    const runner = make();
    const run = (title: string, r = runner) =>
      r.start(
        title === "second" ? "b" : "a",
        0,
        "opus",
        { ...ticket, title },
        async () => (title === "second" ? b : a),
        2,
      );
    for (const result of await Promise.all([run("first"), run("second")])) {
      assert.equal(result.status, "review", JSON.stringify(result.events));
      assert.deepEqual(result.files, ["draft.ts"]);
      assert.doesNotMatch(JSON.stringify(result), /token=private/);
      assert.match(JSON.stringify(result), /opus/);
    }
    assert.ok((await run("resume")).events.some((e) => e.text === "abc123"));
    assert.equal((await run("auth")).status, "failed");
    assert.doesNotMatch(JSON.stringify(runner.read("a")), /token=private/);
    assert.ok(
      (await run("approve")).events.some((e) => e.kind === "approval required"),
    );
    assert.equal((await run("blocked")).status, "failed");
    const claude = await run('claude-result');
    assert.equal(claude.status,'review');
    assert.match(JSON.stringify(claude.events),/Claude denied: Bash/);
    assert.doesNotMatch(JSON.stringify(runner.read('a')?.events), /sensitive-command|private-/);
    assert.ok(claude.events.some(e=>e.text==='Checking fixtures'));
    assert.ok(claude.events.some(e=>e.kind==='tool' && e.text==='Read'));
    assert.ok(claude.events.some(e=>e.kind==='approval required' && e.text.includes('subcommandResults')));
    const source=join(root,'source-0');
    mkdirSync(source);
    const scoped=await runner.start('a',0,'opus',ticket,async()=>({...a,sources:[{repo:'app',revision:'abc',directory:source}]}),2);
    const args=scoped.events.map(e=>e.text);
    assert.equal(args[args.indexOf('--add-dir')+1],source);
    assert.ok(!args.includes(root));
    assert.equal((await run("unchanged")).status, "failed");
    const partial = await run('partial');
    assert.equal(partial.status,'review');
    assert.match(partial.events.at(-1)!.text,/denied approval/);
    assert.doesNotMatch(JSON.stringify(runner.read('a')), /sensitive-command|sensitive-output/);
    assert.equal((await run('partial fatal')).status,'failed');
    const pending = run("slow");
    for (
      let i = 0;
      i < 100 && !runner.read("a")?.events.some((e) => e.text === "waiting");
      i++
    )
      await wait(20);
    const signals = t.mock.method(process, 'kill');
    runner.cancel("a");
    assert.equal((await pending).status, "cancelled");
    assert.equal(signals.mock.callCount(), 1);
    signals.mock.restore();
    const denied = t.mock.method(process, 'kill', () => {
      throw Object.assign(new Error('kill EPERM'), {code:'EPERM'});
    });
    const completed = await run('cleanup');
    denied.mock.restore();
    assert.equal(completed.status, 'review');
    assert.ok(completed.events.some(e=>e.text.includes('EPERM')));
    assert.match(JSON.stringify(await run("slow", make(400))), /timed out/);
    await wait(2100);
    assert.equal(existsSync(join(a.directory, "late")), false);
  },
);
test('Copilot keeps concise activity and resumes without saving raw events', {skip}, async t => {
  const {root,db,workspace}=fixture(t);
  const work=workspace('qa');
  writeFileSync(join(root,'copilot'), `#!/bin/sh
if [ "$1" = --help ]; then echo '-p --output-format --resume'; exit; fi
cat >/dev/null
case "$*" in *--resume*) echo '{"type":"session.error","data":{"message":"Provider unavailable"}}'; exit;; esac
cat <<'END'
{"type":"session.start","data":{"sessionId":"test-thread"}}
{"type":"instruction.update","data":{"content":"hidden"}}
{"type":"session.auto_mode_resolved","data":{"chosenModel":"example"}}
{"type":"assistant.reasoning_delta","data":{"deltaContent":"hidden"}}
{"type":"assistant.message","data":{"content":""}}
{"type":"tool.execution_start","data":{"toolName":"glob","arguments":{"pattern":"hidden"}}}
{"type":"tool.shell_output","data":{"text":"hidden"}}
{"type":"assistant.message","data":{"content":"Draft ready"}}
{"type":"result","result":"Draft ready"}
END
echo draft > login.spec.ts
`,{mode:0o700});
  const runner=agents(db,root);
  const run=()=>runner.start('a',1,'',ticket,async()=>work,1);
  assert.equal((await run()).status,'review');
  const events=runner.read('a')!.events;
  assert.deepEqual(events.slice(3,-1).map(e=>e.text),['example','glob','Draft ready']);
  const resumed=await run();
  assert.equal(resumed.status,'failed');
  assert.ok(resumed.events.some(e=>e.kind==='error' && e.text==='Provider unavailable'));
});
for (const [agent, name] of providers.entries())
  test(
    `installed ${name} smoke`,
    { skip: skip || !process.env.RELAY_AGENT_SMOKE },
    async (t) => {
      if (!(await executable(name))) return t.skip("not installed");
      const { db, workspace } = fixture(t),
        work = workspace("qa");
      execFileSync("git", ["init", "-q", work.directory]);
      writeFileSync(
        join(work.directory, "login-helper.ts"),
        `import type {Page} from '@playwright/test';\nexport async function openRelaySignIn(page:Page){ await page.goto('/sign-in'); }`,
      );
      const live = process.env.RELAY_AGENT_SMOKE === "live";
      const result = await agents(db, undefined, 90000, !live).start(
        "smoke",
        agent,
        "",
        ticket,
        async () => work,
        1,
        criteria=>browserSession({url:'https://relay.example/sign-in',sample:['Sign in','Submit','Welcome','Login form'],criteria}),
      );
      t.diagnostic(JSON.stringify(result.events.slice(0, 3)));
      if (result.status === 'failed') {
        for (const event of result.events.filter(e=>['failed','error','approval required'].includes(e.kind))) {
          t.diagnostic(`${event.kind}: ${event.text.slice(0,240)}`);
        }
      }
      if (live) {
        if (name === 'copilot' && result.status === 'failed') {
          const reply = result.events.findLast(e => e.kind === 'assistant');
          if (reply) t.diagnostic(reply.text.slice(0, 400));
        }
        t.diagnostic(JSON.stringify([...new Set(result.events.map((e) => e.kind))]));
        t.diagnostic(result.events.at(-1)!.text);
        assert.ok(result.actions?.some(a=>a.includes('Submit')), 'Expected an action on the shared sign-in page');
        const spec = result.files.find((f) => /\.spec\.ts$/.test(f));
        assert.ok(spec, "No Playwright spec created");
        assert.match(
          readFileSync(join(work.directory, spec), "utf8"),
          /openRelaySignIn\(/,
        );
        if(name==='codex') assert.ok(
          result.events.some((e) => e.kind === "turn.completed"),
          "Codex did not complete a turn",
        );
      }
      assert.equal(result.status, "review");
    },
  );
