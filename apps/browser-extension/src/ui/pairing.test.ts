import { describe, expect, it } from "vitest";
import {
  getOrCreateAuthToken,
  isPaired,
  computeTokenProof,
  isValidTokenProof,
  markPaired,
  revokePairing
} from "./pairing";

import type { TokenStore } from "./pairing";

function memoryStore(): TokenStore {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key)
  };
}

describe("pairing token", () => {
  it("creates a URL-safe token once and keeps it", () => {
    const store = memoryStore();
    const token = getOrCreateAuthToken(store);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(getOrCreateAuthToken(store)).toBe(token);
  });

  it("remembers that the user paired", () => {
    const store = memoryStore();
    expect(isPaired(store)).toBe(false);
    markPaired(store);
    expect(isPaired(store)).toBe(true);
  });

  it("invalidates the token that Mokun holds when the pairing is revoked", () => {
    const store = memoryStore();
    const held = getOrCreateAuthToken(store);
    markPaired(store);
    revokePairing(store);
    expect(getOrCreateAuthToken(store)).not.toBe(held);
    expect(isPaired(store)).toBe(false);
  });

  const RELAY = "ws://127.0.0.1:4001/secret-path";

  it("computes the documented HMAC-SHA256, base64url without padding", async () => {
    // RFC 4231 style check with a known key and message, computed independently.
    const { createHmac } = await import("node:crypto");
    const expected = createHmac("sha256", "token-for-tests").update(RELAY).digest("base64url");
    expect(await computeTokenProof("token-for-tests", RELAY)).toBe(expected);
  });

  it("connects without asking when the proof matches the relay URL", async () => {
    const store = memoryStore();
    const proof = await computeTokenProof(getOrCreateAuthToken(store), RELAY);
    expect(await isValidTokenProof(proof, RELAY, store)).toBe(true);
  });

  it("asks when the proof is wrong, missing or malformed", async () => {
    const store = memoryStore();
    const proof = await computeTokenProof(getOrCreateAuthToken(store), RELAY);
    // The first character carries only proof bits, and it is swapped for a different one whatever it is.
    const forged = (proof.startsWith("A") ? "B" : "A") + proof.slice(1);
    expect(await isValidTokenProof(forged, RELAY, store)).toBe(false);
    expect(await isValidTokenProof(undefined, RELAY, store)).toBe(false);
    expect(await isValidTokenProof("not base64 !", RELAY, store)).toBe(false);
    expect(await isValidTokenProof(proof + "A", RELAY, store)).toBe(false);
  });

  it("refuses a proof that was made for another relay URL", async () => {
    const store = memoryStore();
    const proof = await computeTokenProof(getOrCreateAuthToken(store), RELAY);
    expect(await isValidTokenProof(proof, "ws://127.0.0.1:4002/secret-path", store)).toBe(false);
  });

  it("refuses the proof of a pairing that was revoked", async () => {
    const store = memoryStore();
    const proof = await computeTokenProof(getOrCreateAuthToken(store), RELAY);
    revokePairing(store);
    expect(await isValidTokenProof(proof, RELAY, store)).toBe(false);
  });
});
