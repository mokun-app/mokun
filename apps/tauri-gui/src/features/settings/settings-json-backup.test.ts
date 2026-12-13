import { describe, expect, it } from "vitest";
import {
  parseSettingsJson,
  redactSettingsForJsonExport,
  serializeSettingsJson
} from "./settings-json-backup.js";

describe("settings-json-backup", () => {
  it("blanks API key fields and custom slot keys on export", () => {
    const redacted = redactSettingsForJsonExport({
      providerApiKey: "sk-live",
      anthropicApiKey: "sk-ant",
      maxTurns: 40,
      customProviders: [{ id: "extra", name: "Custom 2", baseUrl: "http://x", apiKey: "secret" }]
    });
    expect(redacted.providerApiKey).toBe("");
    expect(redacted.anthropicApiKey).toBe("");
    expect(redacted.maxTurns).toBe(40);
    expect(redacted.customProviders).toEqual([
      { id: "extra", name: "Custom 2", baseUrl: "http://x", apiKey: "" }
    ]);
  });

  it("serializes redacted JSON and parses an object back", () => {
    const json = serializeSettingsJson({ providerApiKey: "secret", maxTurns: 12 });
    expect(json).toContain('"providerApiKey": ""');
    expect(json).not.toContain("secret");
    expect(parseSettingsJson(json)).toMatchObject({ maxTurns: 12, providerApiKey: "" });
  });

  it("rejects non-object JSON on import", () => {
    expect(() => parseSettingsJson("[]")).toThrow(/JSON object/);
    expect(() => parseSettingsJson('"nope"')).toThrow(/JSON object/);
  });
});
