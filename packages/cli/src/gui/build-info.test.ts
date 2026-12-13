import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PROTOCOL_VERSION } from "./build-info.js";

// getBuildHash memoizes, so re-import a fresh module instance per test to
// exercise the resolution order deterministically.
async function freshGetBuildHash(): Promise<() => string> {
  vi.resetModules();
  const mod = await import("./build-info.js");
  return mod.getBuildHash as () => string;
}

const original = process.env.MOKUN_BUILD_HASH;

beforeEach(() => {
  delete process.env.MOKUN_BUILD_HASH;
});

afterEach(() => {
  if (original === undefined) delete process.env.MOKUN_BUILD_HASH;
  else process.env.MOKUN_BUILD_HASH = original;
  vi.restoreAllMocks();
});

describe("build-info", () => {
  it("exposes a protocol version", () => {
    expect(PROTOCOL_VERSION).toBeGreaterThan(0);
  });

  it("prefers the MOKUN_BUILD_HASH env override", async () => {
    process.env.MOKUN_BUILD_HASH = "explicit-hash-123";
    const getBuildHash = await freshGetBuildHash();
    expect(getBuildHash()).toBe("explicit-hash-123");
  });

  it("falls back to a stable dev- hash when no manifest/env is present", async () => {
    const getBuildHash = await freshGetBuildHash();
    const first = getBuildHash();
    expect(first).toMatch(/^dev-[0-9a-f]{12}$/);
    // Memoized: repeated calls return the same value.
    expect(getBuildHash()).toBe(first);
  });
});
