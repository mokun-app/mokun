import { describe, expect, it } from "vitest";
import { readConnectedProviders } from "./connected-providers.js";

describe("readConnectedProviders", () => {
  it("decodes rows in the runtime's order", () => {
    const rows = readConnectedProviders([
      {
        provider: "custom:a1",
        label: "Team gateway",
        kind: "custom",
        enabledModelCount: 5,
        credential: "ok",
        isLive: true,
        selfHosted: true
      },
      {
        provider: "anthropic",
        label: "Anthropic",
        kind: "apiKey",
        enabledModelCount: 1,
        credential: "rejected",
        isLive: false
      }
    ]);
    expect(rows?.map((row) => [row.provider, row.credential, row.isLive, row.selfHosted])).toEqual([
      ["custom:a1", "ok", true, true],
      ["anthropic", "rejected", false, false]
    ]);
  });

  it("answers null for an absent field and keeps an empty list", () => {
    expect(readConnectedProviders(undefined)).toBeNull();
    expect(readConnectedProviders("x")).toBeNull();
    expect(readConnectedProviders([])).toEqual([]);
  });

  it("drops malformed rows and defaults unknown credential or count", () => {
    const rows = readConnectedProviders([
      { provider: "", kind: "local" },
      { provider: "x", kind: "bogus" },
      "nope",
      { provider: "lmstudio", kind: "local", credential: "weird", enabledModelCount: -2 }
    ]);
    expect(rows).toEqual([
      {
        provider: "lmstudio",
        label: "lmstudio",
        kind: "local",
        enabledModelCount: 0,
        credential: "ok",
        isLive: false,
        selfHosted: false
      }
    ]);
  });
});
