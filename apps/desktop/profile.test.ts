import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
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
test("IPC rejects untrusted, unknown and malformed requests without writing", () => {
  const db = openProfiles(":memory:");
  const request = db.request;
  for (const args of [[], [null], [{}], ["live"], ["Live", 1]])
    assert.throws(() => request(true, "set", args));
  assert.throws(() => request(false, "set", ["Live"]));
  assert.throws(() => request(true, "get", [1]));
  assert.throws(() => request(true, "delete", []));
  assert.equal(request(true, "get", []), "Demo");
  db.close();
});
