import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTopicDrift,
  computeDrift,
  normalizeTopic,
  weekPlanDrift,
} from "../src/lib/weekDrift.ts";

function day(dayIdx, category, blockMins, focusPlan = "Plan") {
  return {
    dayIdx,
    dayName: "Mon",
    category,
    blockMins,
    sharePct: 0,
    focusPlan,
    suggestedPlatforms: [],
    appTarget: 0,
    proposalTarget: 0,
  };
}

test("computeDrift reports on target, ahead and behind with exact deltas", () => {
  assert.deepEqual(computeDrift(120, 120), {
    plannedMins: 120,
    actualMins: 120,
    deltaMins: 0,
    percent: 100,
    status: "on-target",
    deltaLabel: "On target",
  });

  const ahead = computeDrift(120, 150);
  assert.equal(ahead.status, "ahead");
  assert.equal(ahead.deltaLabel, "+30m");
  assert.equal(ahead.deltaMins, 30);
  assert.equal(ahead.percent, 100);

  const behind = computeDrift(120, 90);
  assert.equal(behind.status, "behind");
  assert.equal(behind.deltaLabel, "-30m");
  assert.equal(behind.deltaMins, -30);
  assert.equal(behind.percent, 75);
});

test("zero planned minutes never divide by zero and stay neutral", () => {
  const unscheduled = computeDrift(0, 45);
  assert.equal(unscheduled.status, "unscheduled");
  assert.equal(unscheduled.plannedMins, 0);
  assert.equal(unscheduled.actualMins, 45);
  assert.equal(unscheduled.deltaLabel, "+45m");
  assert.equal(unscheduled.percent, 100);
  assert.ok(Number.isFinite(unscheduled.percent));

  const empty = computeDrift(0, 0);
  assert.equal(empty.status, "on-target");
  assert.equal(empty.deltaLabel, "On target");
  assert.equal(empty.percent, 0);
  assert.ok(Number.isFinite(empty.percent));

  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -20]) {
    const drift = computeDrift(bad, 30);
    assert.ok(Number.isFinite(drift.percent));
    assert.equal(drift.plannedMins, 0);
  }
});

test("topic matching ignores case and surrounding whitespace", () => {
  assert.equal(normalizeTopic("  FreeLancing "), "freelancing");

  const rows = buildTopicDrift(
    [
      { topic: "freelancing", mins: 120 },
      { topic: "AI_Training", mins: 60 },
    ],
    [
      { topic: " Freelancing ", mins: 90 },
      { topic: " ai_training", mins: 75 },
    ]
  );

  assert.deepEqual(
    rows.map((row) => [row.topic, row.plannedMins, row.actualMins, row.deltaLabel]),
    [
      ["freelancing", 120, 90, "-30m"],
      ["AI_Training", 60, 75, "+15m"],
    ]
  );
});

test("duplicate topics merge and logged-only topics appear as unscheduled", () => {
  const rows = buildTopicDrift(
    [
      { topic: "dev", mins: 60 },
      { topic: " DEV ", mins: 30 },
    ],
    [
      { topic: "Dev", mins: 30 },
      { topic: "learning", mins: 25 },
    ]
  );

  assert.deepEqual(
    rows.map((row) => [row.topic, row.plannedMins, row.actualMins, row.status]),
    [
      ["dev", 90, 30, "behind"],
      ["learning", 0, 25, "unscheduled"],
    ]
  );
});

test("weekPlanDrift uses weekly schedule totals and week bucket actuals", () => {
  const schedule = [
    day(0, "ai_training", 120, "Morning drills"),
    day(1, "freelancing", 120, "Client delivery"),
    day(2, "AI_Training", 60, "Second session"),
  ];
  const week = [
    { category: " ai_training ", targetPct: 67, targetMins: 180, actualMins: 210 },
    { category: "freelancing", targetPct: 33, targetMins: 120, actualMins: 60 },
  ];

  const rows = weekPlanDrift(schedule, week);
  assert.deepEqual(
    rows.map((row) => [
      row.topic,
      row.plannedMins,
      row.actualMins,
      row.deltaLabel,
      row.status,
      row.focusPlan,
    ]),
    [
      ["ai_training", 180, 210, "+30m", "ahead", "Morning drills"],
      ["freelancing", 120, 60, "-60m", "behind", "Client delivery"],
    ]
  );
});
