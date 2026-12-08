import { test } from "node:test";
import assert from "node:assert/strict";
import { blockerToSend, blockerUnchanged } from "../src/lib/blocker.ts";

test("blockerToSend trims and keeps empty string", () => {
  assert.equal(blockerToSend("  hello  "), "hello");
  assert.equal(blockerToSend("   "), "");
  assert.equal(blockerToSend(""), "");
});

test("blockerUnchanged treats empty draft as matching null or empty", () => {
  assert.equal(blockerUnchanged("", null), true);
  assert.equal(blockerUnchanged("   ", null), true);
  assert.equal(blockerUnchanged("", ""), true);
});

test("blockerUnchanged detects real changes", () => {
  assert.equal(blockerUnchanged("new reason", "old reason"), false);
  assert.equal(blockerUnchanged("same", "same"), true);
  assert.equal(blockerUnchanged("", "old reason"), false);
});
