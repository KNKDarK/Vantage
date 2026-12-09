import test from "node:test";
import assert from "node:assert/strict";
import { createPinVerifier, verifyPin } from "../src/lib/localVault.ts";

test("local PIN verifier is salted and accepts only the matching PIN", async () => {
  const first = await createPinVerifier("4826");
  const second = await createPinVerifier("4826");
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.verifier, "4826");
  assert.equal(await verifyPin("4826", first.salt, first.verifier), true);
  assert.equal(await verifyPin("0000", first.salt, first.verifier), false);
});

test("PIN helpers reject empty or malformed credentials", async () => {
  await assert.rejects(createPinVerifier(""));
  assert.equal(await verifyPin("4826", "bad", "bad"), false);
});
