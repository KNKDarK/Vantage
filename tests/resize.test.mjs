import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MIN_W,
  MIN_H,
  clampDimensions,
  parseSize,
  sizeChanged,
} from "../src/lib/resize.ts";

test("clampDimensions never exceeds available width/height", () => {
  const r = clampDimensions(9999, 9999, 543, 415);
  assert.deepEqual(r, { w: 543, h: 415 });
});

test("clampDimensions enforces minimums", () => {
  const r = clampDimensions(0, 0, 1000, 1000);
  assert.equal(r.w, MIN_W);
  assert.equal(r.h, MIN_H);
});

test("clampDimensions is idempotent (no re-expansion)", () => {
  const once = clampDimensions(9999, 9999, 543, 415);
  const twice = clampDimensions(once.w, once.h, 543, 415);
  assert.deepEqual(twice, once);
});

test("clampDimensions supports horizontal-only (null height)", () => {
  const r = clampDimensions(9999, null, 543, 415);
  assert.deepEqual(r, { w: 543, h: null });
  const r2 = clampDimensions(100, null, 543, 415);
  assert.equal(r2.w, 200);
  assert.equal(r2.h, null);
});

test("clampDimensions keeps a drag inside the column (no overlap)", () => {
  const r = clampDimensions(929 + 700, 308 + 400, 929, 308);
  assert.equal(r.w, 929);
  assert.equal(r.h, 308);
});

test("parseSize returns null for missing/invalid data", () => {
  assert.equal(parseSize(null), null);
  assert.equal(parseSize(""), null);
  assert.equal(parseSize("{bad"), null);
  assert.equal(parseSize('{"w":"x","h":1}'), null);
  assert.equal(parseSize('{"w":1,"h":"x"}'), null);
  assert.equal(parseSize('{"w":Infinity,"h":1}'), null);
});

test("parseSize parses valid saved sizes", () => {
  assert.deepEqual(parseSize('{"w":929,"h":308}'), { w: 929, h: 308 });
  assert.deepEqual(parseSize('{"w":929}'), { w: 929, h: null });
  assert.deepEqual(parseSize('{"w":929,"h":null}'), { w: 929, h: null });
});

test("sizeChanged is true only when clamped differs (persistence trigger)", () => {
  const stored = { w: 9999, h: 9999 };
  const clamped = clampDimensions(stored.w, stored.h, 543, 415);
  assert.equal(sizeChanged(stored, clamped), true);
  assert.equal(sizeChanged(clamped, clamped), false);
});

test("stale oversized saved size can never re-expand after clamping", () => {
  const available = { w: 543, h: 415 };
  const stored = parseSize('{"w":9999,"h":9999}');
  assert.ok(stored);
  const clamped = clampDimensions(stored.w, stored.h, available.w, available.h);
  // applied + persisted value is the clamped one, never the stored one
  assert.deepEqual(clamped, available);
  // and re-running on the persisted value keeps it clamped (no re-expansion)
  const persisted = parseSize(JSON.stringify(clamped));
  assert.ok(persisted);
  const again = clampDimensions(persisted.w, persisted.h, available.w, available.h);
  assert.deepEqual(again, available);
});
