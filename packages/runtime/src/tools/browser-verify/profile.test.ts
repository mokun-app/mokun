import { describe, expect, it } from "vitest";

import { formatA11ySnapshot } from "./a11y-snapshot.js";
import { normalizeBrowserVerifyMode, resolveBrowserVerifyProfile } from "./profile.js";

describe("browser verify profile", () => {
  it("defaults verify to no auto-screenshots and recipe merge", () => {
    expect(normalizeBrowserVerifyMode("VERIFY")).toBe("verify");
    const profile = resolveBrowserVerifyProfile("verify");
    expect(profile.screenshot).toBe(false);
    expect(profile.screenshotOnFail).toBe(false);
    expect(profile.snapshot).toBe(false);
    expect(profile.autoBehavioralRecipe).toBe(true);
  });

  it("defaults inspect to screenshot+snapshot without recipe merge", () => {
    const profile = resolveBrowserVerifyProfile("inspect");
    expect(profile.screenshot).toBe(true);
    expect(profile.screenshotOnFail).toBe(false);
    expect(profile.snapshot).toBe(true);
    expect(profile.autoBehavioralRecipe).toBe(false);
  });
});

describe("formatA11ySnapshot", () => {
  it("flattens a compact tree", () => {
    const text = formatA11ySnapshot({
      role: "WebArea",
      name: "Garden",
      children: [
        { role: "button", name: "Plant a Flower" },
        { role: "textbox", name: "What are you grateful for?" }
      ]
    });
    expect(text).toContain('button "Plant a Flower"');
    expect(text).toContain('textbox "What are you grateful for?"');
  });
});
