import { describe, expect, it } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import { openSettings, settingRows } from "./settings.js";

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

  it("changes a value in place with the arrow keys and loses no quick step", async () => {
    const host = testHost({ getSettings: { answerEmoji: false, answerLength: "balanced" } });
    await openSettings(host.app, () => {});
    const row = (label: string) => host.top().options.items.find((item) => item.label === label)!;
    const before = row("Length").hint;
    row("Emoji").step!(1);
    row("Length").step!(1);
    expect(row("Emoji").hint).toBe("On");
    expect(row("Length").hint).not.toBe(before);
    await settle();
    await settle();
    const written = host.calls
      .filter(([method]) => method !== "getSettings")
      .map(([, sent]) => sent);
    expect(JSON.stringify(written)).toContain('"answerEmoji":true');
    expect(JSON.stringify(written)).toContain('"answerLength"');
    expect(host.boxes).toHaveLength(1);
  });
});
