import { describe, expect, it } from "vitest";

import { parseDesignMomentsArgs } from "./design-moments.js";

describe("parseDesignMomentsArgs", () => {
  it("reads the folder, the window and the json flag", () => {
    expect(parseDesignMomentsArgs([])).toEqual({
      tracesDir: undefined,
      sinceHours: undefined,
      json: false
    });
    expect(parseDesignMomentsArgs(["--since-hours", "24", "--json", "--traces", "/tmp/t"])).toEqual(
      {
        tracesDir: "/tmp/t",
        sinceHours: 24,
        json: true
      }
    );
  });

  it("refuses an unknown flag or an unusable value", () => {
    for (const bad of [["--nope"], ["--since-hours"], ["--since-hours", "0"], ["--traces"]]) {
      expect(parseDesignMomentsArgs(bad)).toBeNull();
    }
  });
});
