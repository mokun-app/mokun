import { describe, expect, it } from "vitest";

import { settingsPatchBetween } from "./settings-patch.js";
import { changeSettingsRecord } from "./save-settings-patch.js";
import { withServerSlot, withoutCustomSlot } from "../providers/custom-server.js";
import {
  appendCustomSlot,
  enabledModelsFrom,
  renameEnabledModel,
  setModelOverrides,
  toggleEnabledModel,
  type SettingsRecord
} from "../providers/provider-settings-model.js";

const lark = { provider: "depot", model: "lark" };
const record: SettingsRecord = {
  themeId: "system",
  enabledModels: [{ ...lark, contextTokens: 200_000 }],
  customProviders: [{ id: "shed", name: "Shed", baseUrl: "http://shed.example.invalid/v1" }],
  providerApiKeys: { depot: "" }
};

const models =
  (change: (list: ReturnType<typeof enabledModelsFrom>) => unknown) =>
  (from: SettingsRecord): SettingsRecord => ({
    ...from,
    enabledModels: change(enabledModelsFrom(from))
  });

const between = (change: (from: SettingsRecord) => SettingsRecord) =>
  settingsPatchBetween(record, change(record));

describe("settingsPatchBetween", () => {
  it("names a model that is switched on or off, and only that one", () => {
    expect(between(models((list) => toggleEnabledModel(list, "depot", "wren")))).toEqual({
      enabledModels: { depot: { wren: {} } }
    });
    expect(between(models((list) => toggleEnabledModel(list, "depot", "lark")))).toEqual({
      enabledModels: { depot: { lark: null } }
    });
  });

  it("writes a rename and new limits as the fields that moved", () => {
    expect(between(models((list) => renameEnabledModel(list, "depot", "lark", "Lerche")))).toEqual({
      enabledModels: { depot: { lark: { label: "Lerche" } } }
    });
    expect(
      between(models((list) => setModelOverrides(list, "depot", "lark", { outputTokens: 8192 })))
    ).toEqual({
      enabledModels: { depot: { lark: { contextTokens: null, outputTokens: 8192 } } }
    });
  });

  it("adds, edits and removes a server slot without its key", () => {
    expect(between((from) => appendCustomSlot(from, "barn"))).toEqual({
      customProviders: { barn: { name: expect.any(String) } }
    });
    expect(
      between((from) =>
        withServerSlot(from, { id: "shed", name: "", baseUrl: "http://moved.example.invalid" })
      )
    ).toEqual({ customProviders: { shed: { baseUrl: "http://moved.example.invalid" } } });
    expect(between((from) => withoutCustomSlot(from, "custom:shed"))).toEqual({
      customProviders: { shed: null }
    });
  });

  it("writes the reliability tier, the engine's choices and a map entry on their own", () => {
    expect(between((from) => ({ ...from, modelReliabilityTierOverride: "fragile" }))).toEqual({
      modelReliabilityTierOverride: "fragile"
    });
    expect(between((from) => ({ ...from, localEngine: { useOtherAppsModels: true } }))).toEqual({
      localEngine: { useOtherAppsModels: true }
    });
    expect(between((from) => ({ ...from, providerApiKeys: { depot: "", loft: "" } }))).toEqual({
      providerApiKeys: { loft: "" }
    });
  });

  it("is empty for an unchanged record and ignores the runtime's flat mirror", () => {
    expect(between((from) => ({ ...from, customProviderBaseUrl: "mirror" }))).toEqual({});
  });
});

describe("two writes on one runtime", () => {
  it("keeps what the other client wrote between the read and the write", async () => {
    // What the runtime does with these two keys: a plain key is replaced, models by entry.
    const runtime = { themeId: "system", models: ["lark"] };
    const apply = (patch: SettingsRecord): void => {
      if (typeof patch.themeId === "string") runtime.themeId = patch.themeId;
      const added = (patch.enabledModels as Record<string, object> | undefined)?.depot;
      runtime.models.push(...Object.keys(added ?? {}));
    };
    // Both read the same record before either writes, as two app windows would.
    const port = {
      load: async () => record,
      save: async (_next: SettingsRecord, patch: SettingsRecord) => apply(patch)
    };
    await changeSettingsRecord(port, (from) => ({ ...from, themeId: "dark" }));
    await changeSettingsRecord(
      port,
      models((list) => toggleEnabledModel(list, "depot", "wren"))
    );
    expect(runtime).toEqual({ themeId: "dark", models: ["lark", "wren"] });
  });
});
