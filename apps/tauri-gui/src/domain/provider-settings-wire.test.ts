import { describe, expect, it } from "vitest";
import { nestedUpdateSettingsParams, withNestedProviderFields } from "./provider-settings-wire.js";

describe("withNestedProviderFields", () => {
  it("moves the flat address and key into a created default slot", () => {
    expect(
      withNestedProviderFields({
        theme: "dark",
        customProviderBaseUrl: "https://llm.example.invalid/v1",
        customProviderApiKey: "sk-test-1"
      })
    ).toEqual({
      theme: "dark",
      customProviders: [
        {
          id: "default",
          name: "Custom",
          baseUrl: "https://llm.example.invalid/v1",
          apiKey: "sk-test-1"
        }
      ]
    });
  });

  it("fills only the empty parts of an existing default slot and keeps the other slots", () => {
    const out = withNestedProviderFields({
      customProviderBaseUrl: "https://old.example.invalid/v1",
      customProviderApiKey: "sk-test-2",
      customProviders: [
        { id: "extra", name: "Custom 2", baseUrl: "https://x.example.invalid" },
        { id: "default", name: "Custom", baseUrl: "https://new.example.invalid/v1", apiKey: "" }
      ]
    });
    expect(out).not.toHaveProperty("customProviderBaseUrl");
    expect(out).not.toHaveProperty("customProviderApiKey");
    expect(out.customProviders).toEqual([
      { id: "extra", name: "Custom 2", baseUrl: "https://x.example.invalid" },
      {
        id: "default",
        name: "Custom",
        baseUrl: "https://new.example.invalid/v1",
        apiKey: "sk-test-2"
      }
    ]);
  });

  it("drops empty flat fields without inventing a slot", () => {
    expect(
      withNestedProviderFields({ customProviderBaseUrl: "", customProviderApiKey: "", a: 1 })
    ).toEqual({ a: 1 });
  });
});

describe("nestedUpdateSettingsParams", () => {
  it("rewrites the settings of the call and passes the other params through", () => {
    const params = nestedUpdateSettingsParams({
      replaceAllowedCommands: true,
      settings: { customProviderBaseUrl: "https://llm.example.invalid/v1" }
    });
    expect(params).toEqual({
      replaceAllowedCommands: true,
      settings: {
        customProviders: [
          { id: "default", name: "Custom", baseUrl: "https://llm.example.invalid/v1" }
        ]
      }
    });
    expect(nestedUpdateSettingsParams(undefined)).toBeUndefined();
  });
});
