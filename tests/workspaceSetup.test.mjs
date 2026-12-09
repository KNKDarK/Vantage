import test from "node:test";
import assert from "node:assert/strict";
import { balanceMatrix, setTrackShare } from "../src/lib/workspaceSetup.ts";

test("new tracks split the weekly matrix evenly and sum to 100", () => {
  assert.deepEqual(balanceMatrix(["ai-training", "freelancing", "jobs"]), {
    "ai-training": 34,
    freelancing: 33,
    jobs: 33,
  });
});

test("adding and removing tracks preserves existing shares and rebalances to 100", () => {
  assert.deepEqual(
    balanceMatrix(["ai-training", "freelancing", "jobs"], { "ai-training": 70, freelancing: 30 }),
    { "ai-training": 70, freelancing: 30, jobs: 0 }
  );
  assert.deepEqual(balanceMatrix(["ai-training", "jobs"], { "ai-training": 70, freelancing: 30 }), {
    "ai-training": 100,
    jobs: 0,
  });
});

test("changing one share redistributes the remainder while keeping the total at 100", () => {
  const next = setTrackShare({ a: 50, b: 30, c: 20 }, ["a", "b", "c"], "a", 65);
  assert.deepEqual(next, { a: 65, b: 21, c: 14 });
  assert.equal(Object.values(next).reduce((sum, value) => sum + value, 0), 100);
});

test("a single selected track always receives the full weekly share", () => {
  assert.deepEqual(setTrackShare({ a: 20 }, ["a"], "a", 20), { a: 100 });
});
