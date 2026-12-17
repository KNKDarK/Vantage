import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clientLoadPlan } from "../src/lib/sessionLoad.ts";

test("restore reload skips localStorage migration and visit registration", () => {
  const plan = clientLoadPlan("restore");
  assert.equal(plan.migrateLocalStorage, false);
  assert.equal(plan.registerVisit, false);
});

test("normal startup still migrates localStorage and registers a visit", () => {
  const plan = clientLoadPlan("startup");
  assert.equal(plan.migrateLocalStorage, true);
  assert.equal(plan.registerVisit, true);
});

test("App uses restore mode for onRestored and startup mode for first load", () => {
  const source = readFileSync("src/App.tsx", "utf8");
  assert.match(source, /hydrateClientState\("restore"\)/);
  assert.match(source, /clientLoadPlan\(mode\)/);
  assert.match(source, /if \(plan\.migrateLocalStorage\)/);
  assert.match(source, /if \(plan\.registerVisit\)/);
});
