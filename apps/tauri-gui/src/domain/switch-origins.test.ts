import { describe, expect, it } from "vitest";
import { hasOwnListing, readOwnSwitchKeys } from "./switch-origins.js";

describe("readOwnSwitchKeys", () => {
  it("names the switches the project decides itself", () => {
    const keys = readOwnSwitchKeys({
      switches: {
        skillsEnabled: { value: false, origin: "project" },
        mcpEnabled: { value: true, origin: "global" }
      }
    });
    expect([...(keys ?? [])]).toEqual(["skillsEnabled"]);
  });

  it("knows nothing where the runtime sends no switches", () => {
    expect(readOwnSwitchKeys({ skills: [] })).toBeNull();
  });
});

describe("hasOwnListing", () => {
  it("is true once the project switched off one entry", () => {
    expect(hasOwnListing([{ id: "a" }, { id: "b", projectEnabled: false }])).toBe(true);
    expect(hasOwnListing([{ id: "a", projectEnabled: true }])).toBe(false);
    expect(hasOwnListing(undefined)).toBe(false);
  });
});
