import { describe, expect, it } from "vitest";
import { satisfiesSemverRange } from "./semver-range.js";

describe("satisfiesSemverRange", () => {
  it.each<[string, string, boolean]>([
    ["20.11.0", ">=18", true],
    ["16.20.0", ">=18", false],
    ["18.19.0", ">=18 <19 || >=20", true],
    ["19.9.0", ">=18 <19 || >=20", false],
    ["22.1.0", ">=18 <19 || >=20", true],
    ["20.0.0", "^18.0.0 || ^20.0.0", true],
    ["21.0.0", "^18.0.0 || ^20.0.0", false],
    ["18.5.0", "^18.2.0", true],
    ["18.1.0", "^18.2.0", false],
    ["0.2.5", "^0.2.3", true],
    ["0.3.0", "^0.2.3", false],
    ["0.0.4", "^0.0.3", false],
    ["18.2.9", "~18.2.1", true],
    ["18.3.0", "~18.2.1", false],
    ["18.9.9", "~18", true],
    ["20.5.1", "20.x", true],
    ["21.0.0", "20.x", false],
    ["20.5.1", "20.5", true],
    ["20.6.0", "20.5", false],
    ["20.5.1", "*", true],
    ["20.5.1", "", true],
    ["20.5.1", ">= 18 < 21", true],
    ["22.0.0", ">= 18 < 21", false],
    ["14.0.0", "12 - 16", true],
    ["17.0.0", "12 - 16", false],
    ["16.9.9", "12 - 16", true],
    ["20.0.0", ">19", true],
    ["19.9.0", ">19", false],
    ["20.0.0", "<=20", true],
    ["20.0.1", "<=20", true],
    ["21.0.0", "<=20", false],
    ["20.0.0", "20.0.0", true],
    ["v20.0.0", "=20.0.0", true]
  ])("%s against %j is %s", (version, range, expected) => {
    expect(satisfiesSemverRange(version, range)).toBe(expected);
  });

  it("returns null for expressions it cannot read", () => {
    expect(satisfiesSemverRange("20.0.0", "lts/*")).toBeNull();
    expect(satisfiesSemverRange("20.0.0", ">=18 || latest")).toBeNull();
    expect(satisfiesSemverRange("not-a-version", ">=18")).toBeNull();
  });
});

describe("satisfiesSemverRange prerelease and metadata", () => {
  it("judges the release line of the installed version", () => {
    expect(satisfiesSemverRange("20.0.0-rc.1", ">=20")).toBe(true);
    expect(satisfiesSemverRange("20.0.0-rc.1", "^20.0.0")).toBe(true);
    expect(satisfiesSemverRange("20.0.0+build.5", "20.0.0")).toBe(true);
    expect(satisfiesSemverRange("19.9.9-nightly.1", ">=20")).toBe(false);
  });

  it("reads a range that itself names a prerelease", () => {
    expect(satisfiesSemverRange("20.0.0", ">=20.0.0-rc.1")).toBe(true);
  });

  it("does not guess a partial installed version", () => {
    expect(satisfiesSemverRange("20", ">=18")).toBeNull();
  });
});
