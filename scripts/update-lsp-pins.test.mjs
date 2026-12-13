import { describe, expect, it } from "vitest";

import { newestBelowMajor, npmPackagesOf, resolvePins } from "./update-lsp-pins.mjs";

describe("update-lsp-pins", () => {
  it("collects only npm packages, sorted, once", () => {
    const defaults = {
      a: { install: { method: "npm", packages: ["zed", "alpha"] } },
      b: { install: { method: "npm", packages: ["alpha"] } },
      c: { install: { method: "manual", manualCommand: "pip install tool" } },
      d: {}
    };
    expect(npmPackagesOf(defaults)).toEqual(["alpha", "zed"]);
  });

  it("resolves each package to the version the registry call returns", async () => {
    const pins = await resolvePins(["alpha", "zed"], async (name) => `${name.length}.0.0`);
    expect(pins).toEqual({ alpha: "5.0.0", zed: "3.0.0" });
  });

  it("takes the newest stable release under a major ceiling", async () => {
    const versions = ["4.9.5", "5.10.0", "5.9.3", "5.11.0-beta", "6.0.0", "6.1.0-rc"];
    expect(newestBelowMajor(versions, 6)).toBe("5.10.0");
    expect(newestBelowMajor(versions, 4)).toBeNull();
    const pins = await resolvePins(
      ["alpha", "zed"],
      async () => "9.0.0",
      { zed: 6 },
      async () => versions
    );
    expect(pins).toEqual({ alpha: "9.0.0", zed: "5.10.0" });
  });
});
