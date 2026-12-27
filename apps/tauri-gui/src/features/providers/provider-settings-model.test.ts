import { describe, expect, it } from "vitest";
import {
  EMPTY_FIELD,
  applyProviderDrafts,
  enabledModelsFrom,
  readSettingString,
  removeEnabledModel,
  renameEnabledModel,
  setModelOverrides,
  shownModelName,
  toggleEnabledModel,
  type EnabledModel
} from "./provider-settings-model.js";

const list: EnabledModel[] = [
  { provider: "llamacpp", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf" },
  { provider: "openai", model: "gpt-5.4", label: "Daily driver" }
];

describe("enabledModelsFrom", () => {
  it("keeps a trimmed label and drops an empty or id-equal one", () => {
    const read = enabledModelsFrom({
      enabledModels: [
        { provider: "a", model: "m1", label: "  Mine  " },
        { provider: "a", model: "m2", label: "   " },
        { provider: "a", model: "m3", label: "m3" }
      ]
    });
    expect(read).toEqual([
      { provider: "a", model: "m1", label: "Mine" },
      { provider: "a", model: "m2" },
      { provider: "a", model: "m3" }
    ]);
  });
});

describe("label transitions", () => {
  it("renames one entry by provider + model and leaves the rest", () => {
    const next = renameEnabledModel(list, "llamacpp", "Qwen3.6-35B-A3B-Q4_K_M.gguf", " Qwen big ");
    expect(next[0]).toEqual({
      provider: "llamacpp",
      model: "Qwen3.6-35B-A3B-Q4_K_M.gguf",
      label: "Qwen big"
    });
    expect(next[1]).toBe(list[1]);
    expect(next).toHaveLength(2);
  });

  it("clears the label for an empty or id-equal name", () => {
    expect(renameEnabledModel(list, "openai", "gpt-5.4", "  ")[1]).toEqual({
      provider: "openai",
      model: "gpt-5.4"
    });
    expect(renameEnabledModel(list, "openai", "gpt-5.4", "gpt-5.4")[1]).not.toHaveProperty("label");
  });

  it("does not add an entry for an unchecked model", () => {
    expect(renameEnabledModel(list, "openai", "other", "X")).toEqual(list);
  });

  it("keeps the label through an override save and a toggle", () => {
    const withLimits = setModelOverrides(list, "openai", "gpt-5.4", { contextTokens: 200_000 });
    expect(withLimits[1]).toMatchObject({ label: "Daily driver", contextTokens: 200_000 });
    expect(toggleEnabledModel(withLimits, "llamacpp", "x")[1]).toMatchObject({
      label: "Daily driver"
    });
  });

  it("removes exactly the entry", () => {
    expect(removeEnabledModel(list, "openai", "gpt-5.4")).toEqual([list[0]]);
    expect(removeEnabledModel(list, "llamacpp", "gpt-5.4")).toEqual(list);
  });
});

describe("shownModelName", () => {
  it("shows the label, else the readable id", () => {
    expect(shownModelName(list, "openai", "gpt-5.4")).toBe("Daily driver");
    expect(shownModelName(list, "llamacpp", "Qwen3.6-35B-A3B-Q4_K_M.gguf")).toBe(
      "Qwen3.6-35B-A3B-Q4_K_M"
    );
    expect(shownModelName(list, "other", "gpt-5.4")).toBe("gpt-5.4");
  });
});

describe("the default custom provider", () => {
  const fieldFor = (draft: string) => () => ({ ...EMPTY_FIELD, draft, dirty: true });

  it("writes its address into the default slot", () => {
    const { next } = applyProviderDrafts(
      { customProviders: [] },
      "custom",
      (key) =>
        key === "slot:custom:baseUrl"
          ? fieldFor("  https://new.example.invalid/v1 ")()
          : EMPTY_FIELD,
      {
        defaultBaseUrl: "",
        credentialFields: [{ kind: "baseUrl", setting: "slot:custom:baseUrl", placeholder: "" }]
      }
    );
    expect(next.customProviders).toEqual([
      { id: "default", name: "Custom", baseUrl: "https://new.example.invalid/v1" }
    ]);
  });

  it("reads its address from the default slot only", () => {
    const key = "slot:custom:baseUrl";
    expect(
      readSettingString(
        {
          customProviderBaseUrl: "https://flat.example.invalid",
          customProviders: [{ id: "default", baseUrl: "https://slot.example.invalid" }]
        },
        key
      )
    ).toBe("https://slot.example.invalid");
    expect(readSettingString({ customProviderBaseUrl: "https://flat.example.invalid" }, key)).toBe(
      ""
    );
  });
});
