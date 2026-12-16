import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { apps, tickets, qualifies } from "./renderer/demo.ts";
import { adoUrl, parseAdoUrl, defaults, parseTags } from "./config.ts";
import { openProfiles } from "./profile.ts";
import { detectTools } from "./tools.ts";

test("ADO project URLs support modern, legacy and collection/project forms", () => {
  assert.deepEqual(parseAdoUrl("https://dev.azure.com/r2r0garza/Larkspur"), { organization: "r2r0garza", project: "Larkspur" });
  assert.deepEqual(parseAdoUrl("https://r2r0garza.visualstudio.com/Larkspur"), { organization: "r2r0garza", project: "Larkspur" });
  assert.deepEqual(parseAdoUrl("https://dev.azure.com/r2r0garza/Larkspur/_boards/board"), { organization: "r2r0garza", project: "Larkspur" });
  assert.deepEqual(parseAdoUrl("https://dev.azure.com/r2r0garza/DefaultCollection/Larkspur"), { organization: "r2r0garza", project: "Larkspur" });
  assert.equal(adoUrl({ ...apps[0], ado: "https://r2r0garza.visualstudio.com/Larkspur/_boards/board" }), "https://r2r0garza.visualstudio.com/Larkspur");
  for (const invalid of ["http://dev.azure.com/org/project", "https://user:pass@dev.azure.com/org/project", "https://dev.azure.com/org", "https://example.com/org/project", "https://dev.azure.com/org/project?token=x"])
    assert.throws(() => parseAdoUrl(invalid));
});
test("Storefront uses exact tags, all conditions and restores untagged tickets", () => {
  const rules = { ...apps[0] };
  const ids = () =>
    tickets
      .filter((t) => t.app === 0 && qualifies(t, rules))
      .map((t) => t.index);
  rules.tags = parseTags(" Storefront , storefront-app, storefront-release-1");
  assert.deepEqual(ids(), [0, 3, 6, 9, 10, 13]);
  rules.tags = parseTags("storefront, release-dec-2026");
  rules.match = "all";
  assert.deepEqual(ids(), [0, 10]);
  rules.fields = [[" Platform ", " WEB "]];
  assert.deepEqual(ids(), [0, 10]);
  rules.fields.push(["Priority", "High"]);
  assert.deepEqual(ids(), [0]);
  rules.tags = parseTags(" , ");
  rules.fields = [];
  assert.ok(ids().includes(17));
});
test("edits persist by profile and ID; personal settings follow the user", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "relay-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "relay.sqlite");
  let db = openProfiles(file);
  const first = { ...apps[0], tags: ["storefront"] };
  const second = { ...apps[1], fields: [["Platform", "Web"]] };
  for (const a of [first, second]) db.request(true, "application", ["Live", a]);
  const prefs = { ...defaults, model: "opus", github: 1 };
  db.request(true, "preferences", [{ ...prefs, token: "discard" }]);
  db.close();
  db = openProfiles(file);
  assert.deepEqual(db.request(true, "config", ["Live"]), {
    apps: [first, second],
    prefs,
  });
  const edited = { ...first, name: "Shop", tags: [] };
  db.request(true, "application", ["Live", edited]);
  assert.deepEqual(db.request(true, "config", ["Live"]), {
    apps: [edited, second],
    prefs,
  });
  assert.deepEqual(db.request(true, "config", ["Demo"]), { apps: [], prefs });
  db.close();
});
test("deletion only removes the selected Live application", (t) => {
  const db = openProfiles(":memory:");
  t.after(db.close);
  const remove = (id: unknown) =>
    db.request(true, "deleteLiveApplication", [id]);
  db.request(true, "application", ["Demo", apps[0]]);
  for (const app of apps) db.request(true, "application", ["Live", app]);
  assert.throws(() => remove(apps[0].id));
  db.request(true, "set", ["Live"]);
  assert.throws(() => remove(null));
  assert.throws(() => db.request(false, "deleteLiveApplication", [apps[0].id]));
  remove(apps[0].id);
  assert.throws(() => remove(apps[0].id));
  assert.deepEqual(db.request(true, "config", ["Live"]), {
    apps: apps.slice(1),
    prefs: defaults,
  });
  assert.deepEqual(db.request(true, "config", ["Demo"]), {
    apps: [apps[0]],
    prefs: defaults,
  });
});
test("invalid configuration cannot be saved", () => {
  const db = openProfiles(":memory:");
  for (const patch of [
    { states: ["Ready", " ready "] },
    { fields: [["Platform", "  "]] },
    { dev: "file:///tmp" },
    { test: "https://user:secret@example.com" },
    { qa: "" },
    { defaultQA: "other" },
  ])
    assert.throws(() =>
      db.request(true, "application", ["Demo", { ...apps[0], ...patch }]),
    );
  for (const patch of [
    { limit: 0 },
    { minutes: 1.5 },
    { model: "unsupported" },
    { scope: 2 },
  ])
    assert.throws(() =>
      db.request(true, "preferences", [{ ...defaults, ...patch }]),
    );
  assert.deepEqual(db.request(true, "config", ["Demo"]), {
    apps: [],
    prefs: defaults,
  });
  db.close();
});
test("empty PATH is not an authentication failure", async () =>
  assert.deepEqual(await detectTools(""), {
    az: false,
    gh: false,
    codex: false,
    claude: false,
    copilot: false,
  }));
