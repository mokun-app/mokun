import { describe, expect, it } from "vitest";
import { defaultSettings } from "./default-settings.js";
import {
  normalizeSettingsForCompare,
  providerConnectionChanged,
  settingsAreEquivalent
} from "./settings-equivalence.js";

describe("settingsAreEquivalent", () => {
  it("treats identical settings as equal", () => {
    expect(settingsAreEquivalent(defaultSettings, { ...defaultSettings })).toBe(true);
  });

  it("ignores allowedCommands order", () => {
    const a = { ...defaultSettings, allowedCommands: ["npm", "git"] };
    const b = { ...defaultSettings, allowedCommands: ["git", "npm"] };
    expect(settingsAreEquivalent(a, b)).toBe(true);
  });

  it("detects API key differences (Keychain restore)", () => {
    const a = { ...defaultSettings, providerApiKey: "" };
    const b = { ...defaultSettings, providerApiKey: "secret" };
    expect(settingsAreEquivalent(a, b)).toBe(false);
  });

  it("detects semanticMemoryEnabled flips", () => {
    const a = { ...defaultSettings, semanticMemoryEnabled: true };
    const b = { ...defaultSettings, semanticMemoryEnabled: false };
    expect(settingsAreEquivalent(a, b)).toBe(false);
  });

  it("normalize fills defaults so partial payloads compare cleanly", () => {
    const partial = normalizeSettingsForCompare({
      ...defaultSettings,
      defaultModel: "x"
    });
    expect(partial.maxTurns).toBe(defaultSettings.maxTurns);
  });
});

describe("providerConnectionChanged", () => {
  it("is false when only unrelated fields change", () => {
    const a = defaultSettings;
    const b = { ...defaultSettings, autoMemoryEnabled: false, showTokenCounts: false };
    expect(providerConnectionChanged(a, b)).toBe(false);
  });

  it("is true when provider URL or key changes", () => {
    expect(
      providerConnectionChanged(defaultSettings, {
        ...defaultSettings,
        providerUrl: "http://other:1234/v1"
      })
    ).toBe(true);
    expect(
      providerConnectionChanged(defaultSettings, {
        ...defaultSettings,
        providerApiKey: "new"
      })
    ).toBe(true);
  });
});
