import test from "node:test";
import assert from "node:assert/strict";
import {
  formatMinorDecimal,
  formatMinorUnits,
  parseMinorUnits,
  usdCentsToXp,
} from "../src/lib/money.ts";

test("plain decimal strings parse to exact integer minor units", () => {
  assert.equal(parseMinorUnits("0"), 0);
  assert.equal(parseMinorUnits("0.10"), 10);
  assert.equal(parseMinorUnits("0.2"), 20);
  assert.equal(parseMinorUnits("19.99"), 1999);
  assert.equal(parseMinorUnits("1234.56"), 123456);
});

test("ambiguous, malformed and overflowing inputs are rejected", () => {
  for (const value of [
    "1.005",
    "1e3",
    "NaN",
    "Infinity",
    "-1",
    "+1",
    "",
    "1.",
    ".5",
    "1,000",
    " 1.00",
    "1.2.3",
    "9007199254740992",
  ]) {
    assert.equal(parseMinorUnits(value), null, `${value} must be rejected`);
  }
});

test("0.10 + 0.20 is exactly 0.30 without float drift", () => {
  const total = parseMinorUnits("0.10") + parseMinorUnits("0.20");
  assert.equal(total, 30);
  assert.equal(formatMinorDecimal(total), "0.30");
  assert.equal(formatMinorDecimal(5), "0.05");
  assert.equal(formatMinorDecimal(-5), "-0.05");
  assert.equal(formatMinorUnits(0, "USD"), "$0.00");
  assert.equal(formatMinorUnits(0, "INR"), "₹0.00");
  assert.equal(formatMinorUnits(2029, "USD"), "$20.29");
  assert.equal(formatMinorUnits(2029, "INR"), "₹20.29");
  assert.equal(formatMinorUnits(-5, "USD"), "-$0.05");
  assert.equal(formatMinorUnits(-5, "INR"), "-₹0.05");
});

test("USD cents convert to XP with integer half-up rounding", () => {
  assert.equal(usdCentsToXp(0), 0);
  assert.equal(usdCentsToXp(-5), 0);
  assert.equal(usdCentsToXp(10), 2);
  assert.equal(usdCentsToXp(1999), 300);
});
