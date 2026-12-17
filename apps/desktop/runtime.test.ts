import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createServer } from "node:http";
import { qaRuntime, type QARequest, type Vault } from "./runtime.ts";
const vault: Vault = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => "gnome_libsecret",
  encryptString: (value) => Buffer.from(value).reverse(),
  decryptString: (value) => Buffer.from(value).reverse().toString(),
};

test(
  "nested locked and pinned drafts execute in parallel and survive restart",
  { skip: !process.env.RELAY_QA_SMOKE },
  async (t) => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "relay-qa-")));
    const hits: string[] = [];
    const server = createServer((req, res) => {
      hits.push(req.url!);
      res.end("created");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const addr = server.address();
    assert(addr && typeof addr !== "string");
    t.after(() => {
      server.close();
      rmSync(root, { recursive: true, force: true });
    });
    const path = join(root, "db");
    let db = new DatabaseSync(path),
      qa = qaRuntime(db, vault);
    const cases = await Promise.all(
      ["dev", "test"].map(async (scope) => {
        const directory = join(root, scope, "qa"),
          suite = join(directory, "policy");
        mkdirSync(join(suite, "tests"), { recursive: true });
        execFileSync("git", ["init", "-q"], { cwd: directory });
        writeFileSync(join(directory, ".gitignore"), "node_modules/");
        if (scope === "dev") {
          writeFileSync(
            join(suite, "package.json"),
            JSON.stringify({
              devDependencies: { "@playwright/test": "1.65.0" },
              scripts: { postinstall: "exit 2" },
            }),
          );
          execFileSync(
            "npm",
            ["install", "--ignore-scripts", "--package-lock-only", "--offline"],
            { cwd: suite },
          );
        }
        if (scope === "test") {
          writeFileSync(
            join(directory, "package.json"),
            JSON.stringify({ devDependencies: { playwright: "1.66.0" } }),
          );
          writeFileSync(
            join(directory, "pnpm-lock.yaml"),
            "lockfileVersion: '9.0'\n",
          );
        }
        const spec = "policy/tests/notes-producer.spec.ts";
        writeFileSync(
          join(suite, "playwright.config.ts"),
          `import {defineConfig} from '@playwright/test';export default defineConfig({metadata:{name:'not-a-project'},projects:[{name:'policy'}],testDir:'tests'})`,
        );
        const draft = `import {test,expect} from '@playwright/test';
 if(process.argv.includes('--list')&&(process.env.BASE_URL||process.env.LARKSPUR_PRODUCER_USER))throw Error();
 test('creates a note',async({page})=>{expect(process.env.UNRELATED).toBeUndefined();expect(process.env.LARKSPUR_PRODUCER_USER).toBe('user-${scope}');expect(process.env.LARKSPUR_PRODUCER_PASS).toBe('secret-${scope}');console.log(process.env.LARKSPUR_PRODUCER_PASS);await page.goto(process.env.BASE_URL!);await expect(page.locator('body')).toContainText('created')});test.skip('later',()=>{});`;
        writeFileSync(join(directory, spec), draft);
        writeFileSync(
          join(suite, "tests", "other.spec.ts"),
          `throw Error('wrong spec')`,
        );
        const file = join(root, ".env." + scope);
        writeFileSync(
          file,
          `LARKSPUR_PRODUCER_USER=user-${scope}\nLARKSPUR_PRODUCER_PASS=secret-${scope}\nUNRELATED=ignored`,
        );
        const work = {
          directory,
          repo: "qa",
          base: "main",
          branch: "ticket",
          sources: [],
          artifacts: "",
        };
        const target = `http://127.0.0.1:${addr.port}/${scope}`;
        const call = (input: QARequest, recheck = async () => {}) =>
          qa.request(
            work,
            JSON.stringify(["app", scope === "dev" ? 0 : 1]),
            target,
            input,
            recheck,
          );
        const account = {
          role: "Producer",
          username: "LARKSPUR_PRODUCER_USER",
          password: "LARKSPUR_PRODUCER_PASS",
          ...(scope === "dev"
            ? { file }
            : { shared: true, login: "user-test", secret: "secret-test" }),
        };
        qa.saveAccount(
          JSON.stringify(["app", scope === "dev" ? 0 : 1]),
          account,
        );
        const view = await call({ op: "inspect" });
        assert.equal(view.ready, false);
        const run = {
          op: "run",
          spec,
          role: "Producer",
          approval: view.approval,
        } as const;
        if (scope === "test") {
          assert.equal(view.installDir, join(root, scope));
          assert.equal(view.cwd, suite);
          const setup = await call({ ...run, op: "discover" });
          assert(!existsSync(join(directory, "node_modules")));
          assert.match(setup.message, /Discovered 2/);
        }
        {
          const second = "policy/tests/other.spec.ts";
          writeFileSync(
            join(directory, second),
            `import {test,expect} from '@playwright/test';
            import axe from 'axe-core';
            import AxeBuilder from '@axe-core/playwright';
            test('checks accessibility', async ({page}) => {
              await page.setContent('<button></button>');
              expect(axe.source).toBeTruthy();
              const {violations} = await new AxeBuilder({page}).analyze();
              expect(violations.some(v => v.id === 'button-name')).toBe(true);
            });`,
          );
          const result = await call({ ...run, spec: second });
          assert.equal(result.message, "1 passed, 0 failed, 0 skipped.");
        }
        return { call, run, directory, file, draft };
      }),
    );
    assert.equal(hits.length, 0);
    for (let i = 0; i < 2; i++) {
      await Promise.all(
        cases.map(async ({ call, run }) => {
          const result = await call(run);
          assert.equal(result.message, "1 passed, 0 failed, 1 skipped.");
          assert.doesNotMatch(JSON.stringify(result), /secret-/);
        }),
      );
      db.close();
      assert(!readFileSync(path).includes("secret-"));
      db = new DatabaseSync(path);
      qa = qaRuntime(db, vault);
    }
    assert.equal(hits.filter((x) => x === "/dev").length, 2);
    assert.equal(hits.filter((x) => x === "/test").length, 2);
    const { call, run, directory, file, draft } = cases[0];
    await assert.rejects(
      call(run, async () => {
        throw Error("state changed");
      }),
      /state changed/,
    );
    const other = join(directory, "policy/tests/other.spec.ts");
    writeFileSync(
      other,
      `import {test,expect} from '@playwright/test';test('AC2 failure',()=>expect(process.env.LARKSPUR_PRODUCER_PASS).toBe('wrong'))`,
    );
    const alternate = { ...run, spec: "policy/tests/other.spec.ts" };
    const failingAssertion = readFileSync(other, "utf8");
    writeFileSync(other, `import './missing-helper';`);
    await assert.rejects(call(alternate), /Missing import .\/missing-helper/);
    writeFileSync(other, `throw new Error('secret-private-value')`);
    await assert.rejects(
      call(alternate),
      (e: Error) =>
        e.message.includes("other.spec.ts") &&
        !e.message.includes("secret-private-value"),
    );
    writeFileSync(other, failingAssertion);
    const failed = await call(alternate);
    assert.equal(failed.message, "0 passed, 1 failed, 0 skipped.");
    assert(!JSON.stringify(failed).includes("secret-"));
    assert.deepEqual(qa.history(directory)[0].results[0].criteria, [2]);
    const suite = { ...run, op: "suite" as const };
    assert.match((await call(suite)).message, /1 failed/);
    await assert.rejects(
      call(suite, async () => qa.cancel(directory)),
      /cancelled/,
    );
    db.close();
    db = new DatabaseSync(path);
    qa = qaRuntime(db, vault);
    const history = qa.history(directory);
    assert.deepEqual(
      history.slice(0, 3).map((r) => r.status),
      ["cancelled", "failed", "failed"],
    );
    assert(history.some((r) => r.status === "passed"));
    assert(!JSON.stringify(history).includes("secret-"));
    writeFileSync(other, "export {}");
    assert.match((await call(alternate)).message, /No matching tests/);
    const configPath = join(directory, "policy/playwright.config.ts");
    const originalConfig = readFileSync(configPath, "utf8");
    writeFileSync(
      configPath,
      `import './missing-config-helper';\n${originalConfig}`,
    );
    const preview = await call({ op: "inspect", spec: run.spec });
    await assert.rejects(
      call({ ...run, op: "discover", approval: preview.approval }),
      /Missing import .\/missing-config-helper/,
    );
    writeFileSync(configPath, originalConfig);
    rmSync(file);
    await assert.rejects(call(run), /Account unavailable/);
    writeFileSync(
      join(directory, "policy/playwright.config.ts"),
      "export default {}",
    );
    await assert.rejects(call(run), /Setup changed/);
    assert.equal(readFileSync(join(directory, run.spec), "utf8"), draft);
    assert(!existsSync(join(directory, ".env")));
    db.close();
  },
);

test("preview needs no install and rejects stale approval or local credentials", async (t) => {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "relay-preview-")));
  const db = new DatabaseSync(":memory:");
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  execFileSync("git", ["init", "-q"], { cwd: directory });
  const work = {
    directory,
    repo: "qa",
    base: "main",
    branch: "ticket",
    sources: [],
    artifacts: "",
  };
  const qa = qaRuntime(db),
    spec = "a.spec.ts";
  const call = (input: QARequest) =>
    qa.request(
      work,
      JSON.stringify(["app", 0]),
      "https://example.test",
      input,
      async () => assert.fail(),
    );
  writeFileSync(join(directory, spec), "");
  const config = join(directory, "playwright.config.ts");
  writeFileSync(config, "export default {}");
  const view = await call({ op: "inspect" });
  assert.match(view.commands[0], /@playwright\/test@1\.65\.0/);
  mkdirSync(join(directory, ".relay"));
  const file = join(directory, ".relay", ".env");
  writeFileSync(file, "QA_USER=user\nQA_PASS=pass");
  assert.throws(
    () =>
      qa.saveAccount(JSON.stringify(["app", 0]), {
        file: join(directory, ".relay", ".env"),
        role: "Producer",
        username: "QA_USER",
        password: "QA_PASS",
      }),
    /Account unavailable/,
  );
  writeFileSync(config, 'export default {testDir:"tests"}');
  await assert.rejects(
    call({ op: "approve", spec, approval: view.approval }),
    /Setup changed/,
  );
  assert(!existsSync(join(directory, "node_modules")));
});
