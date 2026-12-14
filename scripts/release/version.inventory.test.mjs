import { describe, expect, it } from "vitest";
import { parseReleaseVersion, releaseVersion, versionMismatches } from "./version.mjs";

describe("release version inventory", () => {
  it("is a plain major.minor.patch", () => {
    expect(() => parseReleaseVersion(releaseVersion())).not.toThrow();
  });

  it("is the same in every place a build reads it from", () => {
    // Fix with `node scripts/release/version.mjs set <version>`, never by hand.
    expect(versionMismatches()).toEqual([]);
  });
});
