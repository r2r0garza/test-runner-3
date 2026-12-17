import { chromium, type Locator } from "playwright";
import { redactSensitive } from "./integrations.ts";
import type { Launch, Frame, Input } from "./studio.ts";

let origin: string;
function allowed(value: string) {
  const target = URL.parse(value);
  return (
    target &&
    ["http:", "https:"].includes(target.protocol) &&
    !target.username &&
    !target.password &&
    target.origin === origin
  );
}
function safe(value: string) {
  return (
    value.length <= 100 &&
    redactSensitive(value) === value &&
    !/password|secret|token|passcode|api.key|\w{32}|@|https?:|\d{6}/i.test(
      value,
    )
  );
}
function samplePage([area, action, result, description]: string[]) {
  return `<!doctype html><style>body{font:22px system-ui;color:#1b2034;margin:0;padding:9% 12%;border-top:8px solid #6044df}p{color:#646e87}button{font:inherit;background:#6044df;color:white;padding:14px 24px;border:0;border-radius:10px}h2{color:#06796e}</style><h1>${area}</h1><p>${description}</p><button onclick="document.querySelector('h2').hidden=false">${action}</button><h2 hidden>${result}</h2>`;
}
async function launch({ url, sample, criteria, login }: Launch) {
  origin = new URL(url).origin;
  const browser = await chromium.launch({ chromiumSandbox: true });
  browser.on("disconnected", () => process.exit());
  process.once("disconnect", () => void browser.close());
  if (!process.connected) return browser.close();
  const context = await browser.newContext({
    serviceWorkers: "block",
    acceptDownloads: false,
    viewport: { width: 1000, height: 620 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  let human = false,
    notice = "";
  const actions: string[] = [];
  context.on("page", (p) => {
    if (p !== page) {
      notice = "Popup blocked";
      void p.close().catch(() => {});
    }
  });
  await context.route("**/*", async (route) => {
    const request = route.request();
    if (request.isNavigationRequest()) {
      try {
        if (!allowed(request.url()) || request.frame().page() !== page) {
          notice = "Navigation blocked";
          return route.abort();
        }
      } catch {
        notice = "Popup blocked";
        return route.abort();
      }
    }
    if (sample)
      return request.url() === url
        ? route.fulfill({ contentType: "text/html", body: samplePage(sample) })
        : route.abort();
    return route.continue();
  });
  // Playwright routing alone misses redirect hops. Keep interception private to this page.
  const cdp = await context.newCDPSession(page);
  cdp.on("Fetch.requestPaused", ({ requestId, request }) => {
    const ok = allowed(request.url);
    if (!ok) notice = "Navigation blocked";
    void (
      ok
        ? cdp.send("Fetch.continueRequest", { requestId })
        : cdp.send("Fetch.failRequest", {
            requestId,
            errorReason: "BlockedByClient",
          })
    ).catch(() => {});
  });
  await cdp.send("Fetch.enable", { patterns: [{ resourceType: "Document" }] });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame() && !allowed(frame.url()))
      void browser.close();
  });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
  if (login) {
    try {
      const target = new URL(page.url());
      if (!allowed(target.href) || (target.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(target.hostname))) throw Error();
      const password = page.locator('input[type=password]:visible');
      await password.waitFor();
      const form = page.locator('form').filter({has: password});
      const user = form.locator('input:is([type=email],[type=text],:not([type])):visible');
      const submit = form.getByRole('button',{name:/^\s*(sign in|log in|login|signin)\s*$/i});
      if (await user.count() !== 1 || await password.count() !== 1 || await submit.count() !== 1 ||
          !await submit.evaluate((button,origin)=>{
            const form=button.closest('form');
            return !!form && new URL(form.action).origin===origin && !button.hasAttribute('formaction') && !button.hasAttribute('formmethod') && !form.querySelector('[autocomplete="new-password"],[autocomplete="one-time-code"]') && (form.method==='post'||!form.hasAttribute('action')&&!form.querySelector('input[type=password][name]'));
          },origin)) throw Error();
      await user.fill(login.username);
      await password.fill(login.password);
      await submit.click();
      await password.waitFor({state:'hidden'});
      await page.waitForLoadState('domcontentloaded');
      if (!allowed(page.url()) || await page.locator('input[autocomplete="one-time-code"]:visible,input[name*=otp i]:visible').count() || await page.getByText(/verification code|two.factor authentication|verify your identity/i).first().isVisible()) throw Error();
    } catch {
      human = true;
      notice = 'Complete sign-in in Studio, then resume.';
    }
  }
  async function image() {
    const data = await page.screenshot({
      type: "jpeg",
      quality: 72,
      mask: [
        ...(login ? [page.getByText(login.username), page.getByText(login.password)] : []),
        page.locator(
          "iframe,canvas,video,[data-sensitive],[contenteditable],input,textarea,select,[role=textbox],pre,code,[autocomplete]:not(form), [id*=secret i],[class*=secret i],[id*=token i],[class*=token i]",
        ),
      ],
      maskColor: "#dcdfea",
    });
    return data.toString("base64");
  }
  async function snapshot() {
    const targets = await page
      .locator(
        "button,a[href],input,textarea,select,label,[role],[data-testid],h1,h2,h3",
      )
      .evaluateAll((nodes) =>
        nodes
          .filter(
            (n) =>
              n.checkVisibility() &&
              !n.closest("[data-sensitive],[contenteditable]"),
          )
          .slice(0, 120)
          .map((node) => ({
            tag: node.tagName,
            role: node.getAttribute("role"),
            name:
              node.getAttribute("aria-label") ||
              (!node.matches("input,textarea,select,[role=textbox]") &&
              !node.querySelector("[data-sensitive],textarea,[contenteditable]")
                ? node.textContent?.trim()
                : undefined),
            label: (node as HTMLInputElement).labels?.[0]?.textContent?.trim(),
            testId: node.getAttribute("data-testid"),
          })),
      );
    return targets.map((t) =>
      Object.fromEntries(Object.entries(t).filter(([, v]) => v && safe(v) && (!login || (!v.includes(login.username) && !v.includes(login.password))))),
    );
  }
  async function perform(input: Input, agent: boolean) {
    const { op } = input;
    if (agent && human) throw Error();
    if (!allowed(page.url())) throw Error();
    if (!agent) {
      if (op === "paused") return human;
      if (op === "frame")
        return {
          image: await image(),
          fields: human
            ? await page
                .locator(
                  "input:not([type]),input[type=text],input[type=email],input[type=password],input[type=search],textarea",
                )
                .evaluateAll((nodes) =>
                  nodes
                    .filter((n) => n.checkVisibility())
                    .slice(0, 64)
                    .map((n) => {
                      const { x, y, width, height } = n.getBoundingClientRect();
                      return {
                        x,
                        y,
                        width,
                        height,
                        focused: n.matches(":focus"),
                        dots: Math.min(
                          16,
                          (n as HTMLInputElement).value.length,
                        ),
                      };
                    }),
                )
            : undefined,
          human,
          origin,
          actions,
          notice,
        } satisfies Frame;
      if (op === "take" || op === "resume") {
        human = op === "take";
        return;
      }
      if (!human) throw Error();
      if (
        op === "key" &&
        typeof input.key === "string" &&
        input.key.length <= 20
      )
        return page.keyboard.press(input.key);
      if (
        op === "text" &&
        typeof input.text === "string" &&
        input.text.length <= 4096
      )
        return input.text.length === 1
          ? page.keyboard.type(input.text)
          : page.keyboard.insertText(input.text);
      if (
        op === "point" &&
        Number.isFinite(input.x) &&
        Number.isFinite(input.y)
      )
        return page.mouse.click(input.x, input.y);
      if (op === "wheel" && Number.isFinite(input.y))
        return page.mouse.wheel(0, input.y);
      throw Error();
    }
    if (op === "handoff") {
      human = true;
      return "Waiting for user";
    }
    if (op === "snapshot") return snapshot();
    if (op === "screenshot") return image();
    if (op === "navigate" && typeof input.path === "string") {
      const target = new URL(input.path, url);
      if (!allowed(target.href) || target.search || target.hash) throw Error();
      await page.goto(target.href, { waitUntil: "domcontentloaded" });
      return snapshot();
    }
    if (op !== "click" && op !== "fill") throw Error();
    const { role, name, label, testId, criterion } = input;
    if (
      !Number.isInteger(criterion) ||
      criterion < 1 ||
      criterion > criteria.length
    )
      throw Error();
    let locator: Locator, code: string;
    const q = JSON.stringify;
    if (role && name && safe(role) && safe(name)) {
      locator = page.getByRole(role, { name, exact: true });
      code = `getByRole(${q(role)}, { name: ${q(name)}, exact: true })`;
    } else if (label && safe(label)) {
      locator = page.getByLabel(label, { exact: true });
      code = `getByLabel(${q(label)}, { exact: true })`;
    } else if (testId && safe(testId)) {
      locator = page.getByTestId(testId);
      code = `getByTestId(${q(testId)})`;
    } else throw Error();
    if ((await locator.count()) !== 1) throw Error();
    if (op === "click") await locator.click();
    else {
      if (
        typeof input.value !== "string" ||
        !safe(input.value) ||
        !(await locator.evaluate(
          (el) =>
            el.matches(
              "textarea,input[type=text],input[type=search],input:not([type])",
            ) &&
            !/password|secret|token|otp|code|card|auth/i.test(el.outerHTML),
        ))
      )
        throw Error();
      await locator.fill(input.value);
    }
    actions.push(
      `AC ${criterion}: page.${code}.${op}(${op === "fill" ? "/* omitted */" : ""})`,
    );
    process.send!({ action: actions.at(-1) });
    return snapshot();
  }
  let queue = Promise.resolve();
  process.on(
    "message",
    ({
      id,
      input,
      agent,
    }: {
      id: number;
      input: Input | { op: "close" };
      agent: boolean;
    }) => {
      if (input.op === "close") {
        void browser.close();
        return;
      }
      queue = queue.then(async () => {
        try {
          const result = await perform(input, agent);
          process.send!({ id, result });
        } catch (err) {
          process.send!({
            id,
            error: err instanceof Error ? err.name : "Error",
          });
        }
      });
    },
  );
  process.send!({ ready: true, result: human ? 'manual' : undefined });
}
process.once(
  "message",
  (options: Launch) =>
    void launch(options).catch((err) => {
      const reason = String(err).includes("Executable doesn")
        ? "Chromium not installed"
        : String(err).startsWith("Error: browserType.launch")
          ? "Chromium launch failed"
          : "Navigation failed";
      process.send!({ error: reason }, () => process.exit(1));
    }),
);
