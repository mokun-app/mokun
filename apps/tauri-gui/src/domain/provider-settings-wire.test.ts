import { describe, expect, it } from "vitest";
import { nestedSettingsParams, withoutFlatProviderFields } from "./provider-settings-wire.js";

describe("withoutFlatProviderFields", () => {
  it("drops the flat mirror and keeps the slots and every other key", () => {
    const slots = [{ id: "default", name: "Custom", baseUrl: "https://llm.example.invalid/v1" }];
    expect(
      withoutFlatProviderFields({
        theme: "dark",
        customProviderBaseUrl: "https://llm.example.invalid/v1",
        customProviderApiKey: "sk-test-1",
        customProviders: slots
      })
    ).toEqual({ theme: "dark", customProviders: slots });
  });
});

describe("nestedSettingsParams", () => {
  const flat = { customProviderBaseUrl: "https://llm.example.invalid/v1", a: 1 };

  it("cleans the settings or the patch of the call and passes the other params through", () => {
    expect(
      nestedSettingsParams("updateSettings", { replaceAllowedCommands: true, settings: flat })
    ).toEqual({ replaceAllowedCommands: true, settings: { a: 1 } });
    expect(nestedSettingsParams("patchSettings", { scope: "project", patch: flat })).toEqual({
      scope: "project",
      patch: { a: 1 }
    });
    expect(nestedSettingsParams("updateSettings", undefined)).toBeUndefined();
    expect(nestedSettingsParams("setModel", { patch: flat })).toEqual({ patch: flat });
  });
});
