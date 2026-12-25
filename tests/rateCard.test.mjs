import test from "node:test";
import assert from "node:assert/strict";
import {
  agreedRateInput,
  comparisonActualText,
  formatAgreedRate,
  initialRateDraft,
  normalizeRateCurrency,
  normalizeRateUnit,
  parseAgreedRateAmount,
  varianceLabel,
  varianceTone,
} from "../src/lib/rateCard.ts";

test("agreed rate input parses plain decimals and rejects unsafe values", () => {
  assert.deepEqual(parseAgreedRateAmount(""), { ok: true, value: "" });
  assert.deepEqual(parseAgreedRateAmount(" 25 "), { ok: true, value: "25.00" });
  assert.deepEqual(parseAgreedRateAmount("19.5"), { ok: true, value: "19.50" });
  assert.deepEqual(parseAgreedRateAmount("1500.75"), { ok: true, value: "1500.75" });

  for (const bad of ["0", "0.00", "-5", "abc", "1e3", "25.999", ".5", "NaN"]) {
    const parsed = parseAgreedRateAmount(bad);
    assert.equal(parsed.ok, false, `${bad} must be rejected`);
  }
});

test("agreed rate formats currency and unit safely", () => {
  assert.equal(formatAgreedRate("USD", 25, "hr"), "$25.00/hr");
  assert.equal(formatAgreedRate("inr", 1500.5, "TASK"), "₹1500.50/task");
  assert.equal(formatAgreedRate("EUR", 25, "hr"), "No agreed rate");
  assert.equal(formatAgreedRate("USD", 25, "day"), "No agreed rate");
  assert.equal(formatAgreedRate("USD", null, "hr"), "No agreed rate");
  assert.equal(formatAgreedRate("USD", 0, "hr"), "No agreed rate");
  assert.equal(formatAgreedRate("USD", Number.NaN, "hr"), "No agreed rate");
});

test("variance labels distinguish underpay, overpay and on target", () => {
  assert.equal(varianceLabel(-20), "-20% under");
  assert.equal(varianceLabel(25.4), "+25% over");
  assert.equal(varianceLabel(0), "On target");
  assert.equal(varianceLabel(null), null);
  assert.equal(varianceLabel(Number.NaN), null);

  assert.equal(varianceTone(-1), "under");
  assert.equal(varianceTone(1), "over");
  assert.equal(varianceTone(0), "target");
  assert.equal(varianceTone(undefined), null);
});

test("comparison actual text matches the agreed currency", () => {
  const base = {
    agreedRateCurrency: "INR",
    agreedRateAmount: 1500,
    agreedRateUnit: "hr",
    effectiveInrPaisePerHr: 120000,
    usdCentsPerHr: 1000,
  };
  assert.equal(comparisonActualText(base), "Actual EFF ₹1200.00/hr");
  assert.equal(
    comparisonActualText({ ...base, agreedRateCurrency: "USD", agreedRateAmount: 25 }),
    "Actual $10.00/hr"
  );
  assert.equal(comparisonActualText({ ...base, agreedRateUnit: "task" }), null);
  assert.equal(comparisonActualText({ ...base, effectiveInrPaisePerHr: 0 }), null);
  assert.equal(comparisonActualText({ ...base, agreedRateCurrency: null }), null);
  assert.equal(comparisonActualText({ ...base, agreedRateAmount: null }), null);
});

test("rate card drafts and normalization handle null legacy rows", () => {
  assert.equal(normalizeRateCurrency(" inr "), "INR");
  assert.equal(normalizeRateCurrency("EUR"), null);
  assert.equal(normalizeRateUnit(" HR "), "hr");
  assert.equal(normalizeRateUnit("day"), null);
  assert.equal(agreedRateInput(null), "");
  assert.equal(agreedRateInput(1500.5), "1500.50");

  assert.deepEqual(
    initialRateDraft({
      agreedRateCurrency: null,
      agreedRateAmount: null,
      agreedRateUnit: null,
      rateCardNotes: null,
    }),
    { amount: "", currency: "USD", unit: "hr", notes: "" }
  );
  assert.deepEqual(
    initialRateDraft({
      agreedRateCurrency: "INR",
      agreedRateAmount: 1500.5,
      agreedRateUnit: "task",
      rateCardNotes: "Net 15",
    }),
    { amount: "1500.50", currency: "INR", unit: "task", notes: "Net 15" }
  );
});
