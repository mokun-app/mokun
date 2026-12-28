import { describe, expect, it } from "vitest";

import { settingRows } from "./settings.js";

const keys = (stored: Record<string, unknown>): string[] =>
  settingRows(stored).map(({ field }) => ("key" in field ? field.key : field.label));

describe("/settings", () => {
  it("offers what the desktop stores, without its window panes", () => {
    const offered = keys({});
    expect(offered).toEqual(
      expect.arrayContaining(["answerLength", "preferredName", "responseInstructions"])
    );
    expect(offered).not.toContain("designEverywhere");
    expect(new Set(offered).size).toBe(offered.length);
  });

  it("never offers a model provider's key, which /connect takes care of", () => {
    expect(
      keys({}).filter((key) => /^(openAi|anthropic|provider|custom).*ApiKey/.test(key))
    ).toEqual([]);
  });

  it("names every setting and gives every list its choices", () => {
    for (const { section, field } of settingRows({})) {
      expect(section).toBeTruthy();
      expect(field.label).toBeTruthy();
      if ("options" in field.control) expect(field.control.options.length).toBeGreaterThan(1);
    }
  });
});
