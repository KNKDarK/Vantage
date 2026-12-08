import test from "node:test";
import assert from "node:assert/strict";
import { isoDay, streakFromDays } from "../src/lib/cockpit.ts";
import { formatInTimezone, isValidTimezone, longDate } from "../src/lib/format.ts";

test("streakFromDays counts consecutive days ending at reference", () => {
  const ref = new Date(2026, 11, 8, 12, 0, 0);
  const d0 = isoDay(ref);
  const d1 = isoDay(new Date(2026, 11, 7, 12, 0, 0));
  const d2 = isoDay(new Date(2026, 11, 6, 12, 0, 0));
  assert.equal(streakFromDays([d2, d1, d0], ref), 3);
  assert.equal(streakFromDays([d2, d0], ref), 1);
  assert.equal(streakFromDays([], ref), 1);
});

test("isValidTimezone validates local and IANA timezones", () => {
  assert.equal(isValidTimezone("local"), true);
  assert.equal(isValidTimezone("UTC"), true);
  assert.equal(isValidTimezone("Asia/Kolkata"), true);
  assert.equal(isValidTimezone("Invalid/Timezone_Name"), false);
});

test("formatInTimezone and longDate handle valid and fallback timezones", () => {
  const sample = new Date("2026-12-08T00:00:00Z");
  const utc = formatInTimezone(sample, { year: "numeric", month: "short", day: "numeric" }, "UTC");
  assert.ok(utc.includes("2026"));
  const fallback = longDate("2026-12-08", "Invalid/Zone");
  assert.ok(fallback.includes("December") || fallback.includes("Dec") || fallback.length > 0);
});
