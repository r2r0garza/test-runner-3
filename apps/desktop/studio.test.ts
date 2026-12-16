import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { browserSession } from "./studio.ts";

test(
  "two Chromium flows, one private MCP connection, handoff and origin enforcement",
  { timeout: 30000 },
  async (t) => {
    let outside = 0;
    const other = createServer((req, res) => {
      outside++;
      res.end();
    }).listen(0, "127.0.0.1");
    await once(other, "listening");
    const off = `http://127.0.0.1:${(other.address() as { port: number }).port}`;
    const site = createServer((req, res) => {
      if (req.url === "/redirect") {
        res.writeHead(302, { location: off });
        res.end();
        return;
      }
      res.setHeader("Content-Type", "text/html");
      res.end(
        `<h1>${req.url}</h1><input autofocus type=password><button onclick="localStorage.done='yes';document.querySelector('h1').innerText='Done'">Save</button><button onclick="window.open('${off}')">Popup</button><button>Repeat</button><button>Repeat</button><script>if(localStorage.done)document.querySelector('h1').innerText='Done'</script>`,
      );
    }).listen(0, "127.0.0.1");
    await once(site, "listening");
    const url = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
    const [a, b] = ["first", "second"].map((path) =>
      browserSession({ url: url + "/" + path, criteria: ["Save"] }),
    );
    t.after(() => {
      a.close();
      b.close();
      site.close();
      other.close();
    });
    await Promise.all([a.ready, b.ready]);
    const config = await a.connect();
    const first = spawn(config.command, config.args);
    first.stdin.write('{"id":1,"method":"tools/list"}\n');
    await once(first.stdout,'data');
    const disconnected = once(first,'exit');
    assert.equal(a.resetUnusedClient(),true);
    await disconnected;
    const cli = spawn(config.command, config.args);
    t.after(() => {
      cli.kill();
    });
    const lines = createInterface({ input: cli.stdout });
    async function tool(name: string) {
      cli.stdin.write(
        JSON.stringify({
          id: 1,
          jsonrpc: "2.0",
          method: "tools/call",
          params: { name },
        }) + "\n",
      );
      return JSON.parse((await once(lines, "line"))[0]).result;
    }
    const click = {
      op: "click",
      role: "button",
      name: "Save",
      criterion: 1,
    } as const;
    const before = await a.call({ op: "frame" });
    assert.equal((await tool("screenshot")).content[0].data, before.image);
    assert.equal(a.resetUnusedClient(),false);
    assert.notEqual((await b.call({ op: "frame" })).image, before.image);
    await a.call({ op: "take" });
    const [field] = (await a.call({ op: "frame" })).fields;
    await a.call({ op: "point", x: field.x + 4, y: field.y + 4 });
    await a.call({ op: "text", text: "A" });
    await a.call({ op: "text", text: "private-value" });
    const typed = await a.call({ op: "frame" });
    assert.equal(typed.fields[0].focused, true);
    assert.equal(typed.fields[0].dots, 14);
    assert.doesNotMatch(JSON.stringify(typed), /private-value/);
    await a.call({ op: "key", key: "Backspace" });
    assert.equal((await a.call({ op: "frame" })).fields[0].dots, 13);
    assert.equal((await tool("snapshot")).isError, true);
    await assert.rejects(a.call(click, true));
    await a.call({ op: "resume" });
    assert.doesNotMatch(
      JSON.stringify(await tool("snapshot")),
      /private-value/,
    );
    await assert.rejects(a.call({ ...click, name: "Repeat" }, true));
    await assert.rejects(a.call({ ...click, criterion: 2 }, true));
    await assert.rejects(a.call({ op: "navigate", path: off }, true));
    await a.call({ ...click, name: "Popup" }, true);
    await a.call(click, true);
    assert.match(JSON.stringify(await tool("snapshot")), /Done/);
    assert.match(a.actions.at(-1)!, /AC 1: page.getByRole.*Save/);
    assert.notEqual((await a.call({ op: "frame" })).image, before.image);
    const exit = once(cli, "exit");
    a.close();
    await exit;
    await assert.rejects(a.call(click, true));
    assert.doesNotMatch(
      JSON.stringify(await b.call({ op: "navigate", path: "/second" }, true)),
      /Done/,
    );
    await b.call(click, true);
    await assert.rejects(b.call({ op: "navigate", path: "/redirect" }, true));
    assert.equal(outside, 0);
  },
);
