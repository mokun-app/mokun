import { describe, expect, it } from "vitest";

import type { AppSettings } from "./app-settings.js";
import { defaultSettings } from "./default-settings.js";
import { applySettingsPatch, settingsPatchProblem } from "./settings-patch.js";

const BASE: AppSettings = {
  ...defaultSettings,
  maxTurns: 12,
  enabledModels: [
    { provider: "zai", model: "glm-test", label: "Work", contextTokens: 64000 },
    { provider: "openrouter", model: "acme/model-x" }
  ],
  customProviders: [{ id: "lab", name: "Lab", baseUrl: "https://lab.example.invalid/v1" }]
};

const patched = (patch: Record<string, unknown>): AppSettings => {
  expect(settingsPatchProblem(patch)).toBeUndefined();
  return applySettingsPatch(BASE, patch);
};

describe("applySettingsPatch", () => {
  it("edits one checked model in place, drops a cleared override and unchecks by null", () => {
    const next = patched({
      enabledModels: {
        zai: { "glm-test": { label: "Home", contextTokens: null } },
        openrouter: { "acme/model-x": null }
      }
    });
    expect(next.enabledModels).toEqual([{ provider: "zai", model: "glm-test", label: "Home" }]);
  });

  it("adds and removes a custom slot by id", () => {
    const added = patched({
      customProviders: { box: { name: "Box", baseUrl: "https://box.example.invalid/v1" } }
    });
    expect(added.customProviders?.map((slot) => slot.id)).toEqual(["lab", "box"]);
    expect(patched({ customProviders: { lab: null } }).customProviders).toEqual([]);
  });

  it("returns a plain setting to its default for null and leaves the rest", () => {
    const next = patched({ maxTurns: null });
    expect(next.maxTurns).toBe(defaultSettings.maxTurns);
    expect(next.enabledModels).toBe(BASE.enabledModels);
  });

  it("refuses a patch that is no object", () => {
    expect(settingsPatchProblem([])).toMatch(/object/);
    expect(settingsPatchProblem(undefined)).toMatch(/object/);
  });
});
