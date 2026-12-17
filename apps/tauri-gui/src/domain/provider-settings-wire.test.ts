import { describe, expect, it } from "vitest";
import { nestedUpdateSettingsParams, withoutFlatProviderFields } from "./provider-settings-wire.js";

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

describe("nestedUpdateSettingsParams", () => {
  it("cleans the settings of the call and passes the other params through", () => {
    expect(
      nestedUpdateSettingsParams({
        replaceAllowedCommands: true,
        settings: { customProviderBaseUrl: "https://llm.example.invalid/v1", a: 1 }
      })
    ).toEqual({ replaceAllowedCommands: true, settings: { a: 1 } });
    expect(nestedUpdateSettingsParams(undefined)).toBeUndefined();
  });
});
