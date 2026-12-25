import test from "node:test";
import assert from "node:assert/strict";
import { activeBillTotals, goalProgress, netSurplus, streakLabel } from "../src/lib/goals.ts";

test("goal progress handles zero, missing and invalid targets without division by zero", () => {
  for (const target of [0, -100, Number.NaN, Number.POSITIVE_INFINITY]) {
    const progress = goalProgress(target, 500);
    assert.equal(progress.percentage, 0);
    assert.equal(progress.remaining, 0);
    assert.equal(progress.clampedPercent, 0);
    assert.equal(progress.complete, false);
    assert.ok(Number.isFinite(progress.percentage));
  }
});

test("goal progress reports completion, remaining and over-target values", () => {
  const partial = goalProgress(1000, 800);
  assert.ok(Math.abs(partial.percentage - 80) < 1e-9);
  assert.equal(partial.remaining, 200);
  assert.equal(partial.clampedPercent, 80);
  assert.equal(partial.complete, false);

  const over = goalProgress(1000, 1500);
  assert.ok(Math.abs(over.percentage - 150) < 1e-9);
  assert.equal(over.remaining, 0);
  assert.equal(over.clampedPercent, 100);
  assert.equal(over.complete, true);

  const exact = goalProgress(500, 500);
  assert.equal(exact.percentage, 100);
  assert.equal(exact.remaining, 0);
  assert.equal(exact.complete, true);

  const noEarned = goalProgress(500, Number.NaN);
  assert.equal(noEarned.percentage, 0);
  assert.equal(noEarned.remaining, 500);
  assert.equal(noEarned.complete, false);
});

test("active bill totals ignore inactive bills and keep currencies separate", () => {
  const totals = activeBillTotals([
    { amount: 12000, currency: "INR", active: true },
    { amount: 999, currency: "INR", active: false },
    { amount: 25, currency: "USD", active: true },
    { amount: 50, currency: "EUR", active: true },
    { amount: -5, currency: "USD", active: true },
  ]);
  assert.deepEqual(totals, { INR: 12000, USD: 25 });
});

test("net surplus and streak labels handle safe defaults", () => {
  assert.equal(netSurplus(1000, 300), 700);
  assert.equal(netSurplus(1000, 1500), -500);
  assert.equal(netSurplus(Number.NaN, 300), -300);
  assert.equal(netSurplus(1000, Number.NaN), 1000);

  assert.equal(streakLabel(0), "No month streak yet");
  assert.equal(streakLabel(1), "1 month on target");
  assert.equal(streakLabel(4), "4 months on target");
  assert.equal(streakLabel(Number.NaN), "No month streak yet");
});
