import { test } from "node:test";
import assert from "node:assert/strict";
import { base58Decode, base58Encode, isValidSolanaAddress } from "../src/base58.js";

// Test fixtures only. These addresses are used to check validation logic,
// never presented as live data.
test("valid 32 byte addresses are accepted", () => {
  assert.equal(isValidSolanaAddress("11111111111111111111111111111111"), true);
  assert.equal(isValidSolanaAddress("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), true);
  assert.equal(isValidSolanaAddress("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), true);
});

test("invalid addresses are rejected before any network call", () => {
  assert.equal(isValidSolanaAddress(""), false);
  assert.equal(isValidSolanaAddress("not an address"), false);
  assert.equal(isValidSolanaAddress("0x7203fbc315d858f108f82146e1c83e7e66948f05"), false);
  assert.equal(isValidSolanaAddress("1111111111111111111111111111111"), false);
  assert.equal(isValidSolanaAddress("111111111111111111111111111111111"), false);
  assert.equal(isValidSolanaAddress(null), false);
  assert.equal(isValidSolanaAddress(42), false);
});

test("base58 round trip preserves bytes", () => {
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => (i * 37) % 256);
  const encoded = base58Encode(bytes);
  assert.deepEqual([...base58Decode(encoded)], [...bytes]);
  assert.equal(base58Decode("0OIl"), null);
});
