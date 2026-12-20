import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDayPatch,
  categoryShares,
  daySharePercentages,
  parseBlockMins,
  sharePercentages,
} from "../src/lib/schedule.ts";

function day(dayIdx, dayName, category, blockMins, focusPlan = "Plan") {
  return {
    dayIdx,
    dayName,
    category,
    blockMins,
    sharePct: 0,
    focusPlan,
    suggestedPlatforms: [],
    appTarget: 0,
    proposalTarget: 0,
  };
}

test("day percentages differ from category percentages for 165x5, 290, 200", () => {
  const schedule = [
    day(0, "Mon", "job_applying", 165),
    day(1, "Tue", "freelancing", 290),
    day(2, "Wed", "dev", 200),
    day(3, "Thu", "job_applying", 165),
    day(4, "Fri", "job_applying", 165),
    day(5, "Sat", "job_applying", 165),
    day(6, "Sun", "job_applying", 165),
  ];

  const dayPercents = daySharePercentages(schedule);
  assert.deepEqual(
    schedule.map((item) => dayPercents[item.dayIdx]),
    [13, 22, 15, 13, 13, 12, 12]
  );
  assert.equal(
    schedule.reduce((sum, item) => sum + dayPercents[item.dayIdx], 0),
    100
  );

  const categories = categoryShares(schedule);
  assert.deepEqual(
    categories.map((item) => [item.category, item.mins, item.sharePct]),
    [
      ["job_applying", 825, 63],
      ["freelancing", 290, 22],
      ["dev", 200, 15],
    ]
  );
  assert.equal(
    categories.reduce((sum, item) => sum + item.sharePct, 0),
    100
  );
});

test("zero total minutes produce 0% without NaN or Infinity", () => {
  const empty = [
    day(0, "Mon", "dev", 0),
    day(1, "Tue", "dev", 0),
    day(2, "Wed", "learning", 0),
  ];
  assert.deepEqual(sharePercentages([0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(
    Object.values(daySharePercentages(empty)),
    [0, 0, 0]
  );
  assert.deepEqual(
    categoryShares(empty).map((item) => item.sharePct),
    [0, 0]
  );
  for (const value of sharePercentages([0, 0, 0])) {
    assert.ok(Number.isFinite(value));
  }
});

test("percentages recompute after block_mins or category edits", () => {
  let schedule = [
    day(0, "Mon", "job_applying", 210),
    day(1, "Tue", "freelancing", 145),
    day(2, "Wed", "job_applying", 210),
    day(3, "Thu", "dev", 200),
    day(4, "Fri", "job_applying", 205),
    day(5, "Sat", "freelancing", 145),
    day(6, "Sun", "job_applying", 205),
  ];
  let categories = categoryShares(schedule);
  assert.deepEqual(
    categories.map((item) => [item.category, item.sharePct]),
    [
      ["job_applying", 63],
      ["freelancing", 22],
      ["dev", 15],
    ]
  );

  schedule = schedule.map((item) =>
    item.dayIdx === 3 ? { ...item, blockMins: 400 } : item
  );
  const afterBlockEdit = daySharePercentages(schedule);
  assert.equal(
    Object.values(afterBlockEdit).reduce((sum, value) => sum + value, 0),
    100
  );
  assert.equal(afterBlockEdit[3], 26);
  categories = categoryShares(schedule);
  assert.equal(categories.find((item) => item.category === "dev").sharePct, 26);
  assert.equal(
    categories.reduce((sum, item) => sum + item.sharePct, 0),
    100
  );

  schedule = schedule.map((item) =>
    item.dayIdx === 0 ? { ...item, category: "learning" } : item
  );
  categories = categoryShares(schedule);
  assert.deepEqual(
    categories.map((item) => [item.category, item.mins, item.sharePct]),
    [
      ["learning", 210, 14],
      ["freelancing", 290, 19],
      ["job_applying", 620, 41],
      ["dev", 400, 26],
    ]
  );
  assert.equal(
    categories.reduce((sum, item) => sum + item.sharePct, 0),
    100
  );
});

test("block minutes validation rejects blank, negative, fractional, NaN and out-of-range", () => {
  for (const raw of ["", "   ", "-10", "12.5", "NaN", "Infinity", "1e2", "abc", "1441"]) {
    const result = parseBlockMins(raw);
    assert.equal(result.ok, false, `${JSON.stringify(raw)} must be rejected`);
  }
  for (const raw of ["0", " 5 ", "200", "1440"]) {
    const result = parseBlockMins(raw);
    assert.equal(result.ok, true, `${JSON.stringify(raw)} must be accepted`);
  }
  assert.equal(parseBlockMins("200").value, 200);
  assert.equal(parseBlockMins("0").value, 0);
  assert.equal(parseBlockMins("1440").value, 1440);
});

test("flush-on-close patch logic combines dirty fields and blocks invalid drafts", () => {
  const saved = day(2, "Wed", "dev", 200, "Original plan");

  assert.deepEqual(
    buildDayPatch(saved, { category: "dev", plan: "Original plan", blockMins: "200" }),
    { patch: null, error: null }
  );

  assert.deepEqual(
    buildDayPatch(saved, {
      category: "freelancing",
      plan: "  Updated plan  ",
      blockMins: " 245 ",
    }),
    {
      patch: { category: "freelancing", focusPlan: "Updated plan", blockMins: 245 },
      error: null,
    }
  );

  assert.deepEqual(
    buildDayPatch(saved, { category: "dev", plan: "   ", blockMins: "200" }),
    { patch: { focusPlan: "" }, error: null },
    "clearing the focus plan is saved instead of silently ignored"
  );

  const blank = buildDayPatch(saved, { category: "dev", plan: "Original plan", blockMins: "" });
  assert.equal(blank.patch, null);
  assert.match(blank.error, /required/i);

  const negative = buildDayPatch(saved, {
    category: "dev",
    plan: "Original plan",
    blockMins: "-10",
  });
  assert.equal(negative.patch, null);
  assert.match(negative.error, /whole number/i);

  const tooHigh = buildDayPatch(saved, {
    category: "dev",
    plan: "Original plan",
    blockMins: "1441",
  });
  assert.equal(tooHigh.patch, null);
  assert.match(tooHigh.error, /between 0 and 1440/i);

  const badCategory = buildDayPatch(saved, {
    category: "not-a-category",
    plan: "Original plan",
    blockMins: "200",
  });
  assert.equal(badCategory.patch, null);
  assert.match(badCategory.error, /valid category/i);
});
