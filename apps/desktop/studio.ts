import { fork } from "node:child_process";
import { createServer, type Socket } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Page } from "playwright";
export type Launch = { url: string; sample?: string[]; criteria: string[]; login?: {username:string;password:string} };
export type Frame = {
  image: string;
  human: boolean;
  fields?: {
    x: number;
    y: number;
    width: number;
    height: number;
    focused: boolean;
    dots: number;
  }[];
  origin: string;
  actions: string[];
  notice: string;
};
export type Input =
  | { op: "frame" | "take" | "resume" | "stop" | "paused" }
  | { op: "point"; x: number; y: number }
  | { op: "key"; key: string }
  | { op: "text"; text: string }
  | { op: "wheel"; y: number }
  | { op: "snapshot" | "screenshot" | "handoff" }
  | { op: "navigate"; path: string }
  | {
      op: "click" | "fill";
      criterion: number;
      role?: Parameters<Page["getByRole"]>[0];
      name?: string;
      label?: string;
      testId?: string;
      value?: string;
    };
export const browserTools = [
  "snapshot",
  "screenshot",
  "navigate",
  "click",
  "fill",
  "handoff",
];
const tools = browserTools.map((name) => ({
  name,
  annotations: { readOnlyHint: name === 'snapshot' || name === 'screenshot' },
  description:
    name === "handoff"
      ? "Wait for the user to sign in and resume"
      : name === "navigate"
        ? "Open same-origin path"
        : name === "click" || name === "fill"
          ? "Use role + name, label or testId and 1-based criterion. Never enter credentials."
          : `Current page ${name}`,
  inputSchema: {
    type: "object",
    properties:
      name === "navigate"
        ? { path: { type: "string" } }
        : name === "click" || name === "fill"
          ? {
              role: { type: "string" },
              name: { type: "string" },
              label: { type: "string" },
              testId: { type: "string" },
              criterion: { type: "integer" },
              ...(name === "fill" ? { value: { type: "string" } } : {}),
            }
          : {},
    additionalProperties: false,
  },
}));
export function browserSession(options: Launch) {
  const worker = fork(
    import.meta.url.endsWith(".ts")
      ? new URL("./browser.ts", import.meta.url)
      : join(__dirname, "browser.js"),
    [],
    {
      execArgv: [],
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: {
        ELECTRON_RUN_AS_NODE: "1",
        HOME: process.env.HOME,
        PATH: process.env.PATH,
        PLAYWRIGHT_BROWSERS_PATH:
          process.env.PLAYWRIGHT_BROWSERS_PATH ||
          process.env.RELAY_BROWSER_CACHE ||
          undefined,
      },
    },
  );
  worker.send(options);
  let seq = 0,
    closed = false,
    client: Socket | undefined,
    release: (() => void) | undefined;
  let paused = false;
  let control: ((human: boolean) => void) | undefined;
  function onControl(listener?: (human: boolean) => void) {
    control = listener;
    if (paused) control?.(true);
  }
  const actions: string[] = [];
  const pending = new Map<
    number,
    { resolve: (value: any) => void; reject: (error: Error) => void }
  >();
  const ready = new Promise<void>((resolve, reject) =>
    pending.set(0, { resolve, reject }),
  );
  let toolCalled = false;
  function resetUnusedClient() {
    if (closed || toolCalled) return false;
    client?.destroy();
    client = undefined;
    return true;
  }
  const server = createServer((socket) => {
    if (client || closed) return socket.destroy();
    client = socket;
    socket.on("error", () => socket.destroy());
    createInterface({ input: socket }).on("line", async (line) => {
      let id: unknown;
      function send(payload: object) {
        if (!closed && !socket.destroyed)
          socket.write(
            JSON.stringify({ jsonrpc: "2.0", id, ...payload }) + "\n",
          );
      }
      try {
        const msg = JSON.parse(line);
        id = msg.id;
        if (id === undefined) return;
        if (msg.method === "initialize")
          return send({
            result: {
              protocolVersion: msg.params.protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: "relay", version: "1" },
            },
          });
        if (msg.method === "tools/list") return send({ result: { tools } });
        if (msg.method === "ping") return send({ result: {} });
        if (
          msg.method !== "tools/call" ||
          !tools.some((t) => t.name === msg.params.name)
        )
          return send({ error: { code: -32601, message: "Unknown tool" } });
        if (socket !== client) return;
        toolCalled = true;
        const op = msg.params.name;
        const result = await call({ ...msg.params.arguments, op }, true);
        send({
          result: {
            content: [
              op === "screenshot"
                ? { type: "image", mimeType: "image/jpeg", data: result }
                : { type: "text", text: JSON.stringify(result) },
            ],
          },
        });
      } catch {
        send({
          result: {
            isError: true,
            content: [
              {
                type: "text",
                text: "Paused or action denied. Check origin, unique locator and criterion.",
              },
            ],
          },
        });
      }
    });
  });
  let dir = "";
  function close() {
    if (closed) return;
    closed = true;
    if (paused) control?.(false);
    release?.();
    client?.destroy();
    server.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
    for (const [id, p] of pending)
      p.reject(
        Error(
          id
            ? "Browser closed"
            : "Cannot open page. Check the environment and Playwright Chromium installation.",
        ),
      );
    pending.clear();
    if (worker.connected) worker.disconnect();
    const timer = setTimeout(() => worker.kill(), 2000);
    timer.unref();
    worker.once("exit", () => clearTimeout(timer));
  }
  worker
    .on("error", close)
    .on("exit", close)
    .on(
      "message",
      ({
        id = 0,
        result,
        error,
        action,
      }: {
        id?: number;
        result?: unknown;
        error?: string;
        action?: string;
      }) => {
        if (action) {
          actions.push(action);
          return;
        }
        if (error && !id) {
          pending.get(0)?.reject(Error(error));
          return close();
        }
        if (!id && result === 'manual') paused = true;
        const p = pending.get(id);
        pending.delete(id);
        if (error) p?.reject(Error("Browser action denied " + error));
        else p?.resolve(result);
      },
    );
  async function call(input: Input, agent = false) {
    await ready;
    if (closed) throw Error("Browser closed");
    const id = ++seq;
    const result = await new Promise<any>((resolve, reject) => {
      pending.set(id, {
        resolve,
        reject: (e) => reject(Error(`${input.op}: ${e.message}`)),
      });
      worker.send({ input, agent, id });
    });
    if (closed) throw Error("Browser closed");
    if (
      input.op === "take" ||
      input.op === "handoff" ||
      input.op === "resume"
    ) {
      const next = input.op !== "resume";
      if (next !== paused) {
        paused = next;
        control?.(paused);
      }
    }
    if (input.op === "handoff") {
      await new Promise<void>((done) => (release = done));
      return "User resumed";
    }
    if (input.op === "resume") {
      release?.();
      release = undefined;
    }
    return result;
  }
  async function connect() {
    await ready;
    if (closed || dir) throw Error("Browser unavailable");
    dir = mkdtempSync("/tmp/relay-");
    const path = join(dir, "mcp");
    await new Promise<void>((resolve, reject) =>
      server.once("error", reject).listen(path, resolve),
    );
    return {
      command: "node",
      args: [
        "-e",
        `const s=require('node:net').connect(${JSON.stringify(path)});process.stdin.pipe(s).pipe(process.stdout);s.on('close',()=>process.exit())`,
      ],
    };
  }
  return { ready, call, connect, close, actions, onControl, resetUnusedClient };
}
export type BrowserSession = ReturnType<typeof browserSession>;
