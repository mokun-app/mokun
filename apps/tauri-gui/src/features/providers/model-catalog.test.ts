import { describe, expect, it } from "vitest";
import {
  withOwnModel,
  catalogInputsChanged,
  catalogModelOptions,
  groupModelOptions,
  orderedForPicker,
  resolveRoleCatalogModelChoice
} from "./model-catalog.js";

const settings = {
  provider: "lmstudio",
  defaultModel: "qwen3.6-35b",
  enabledModels: [
    { provider: "lmstudio", model: "qwen3.6-35b" },
    { provider: "openrouter", model: "vendor/small" },
    { model: "legacy-no-provider" }
  ]
};

describe("model catalog (Swift catalogGroups / RoleCatalogModelChoice)", () => {
  it("lists checked models, an entry without provider on the live provider", () => {
    expect(catalogModelOptions(settings)).toEqual([
      { provider: "lmstudio", model: "qwen3.6-35b" },
      { provider: "openrouter", model: "vendor/small" },
      { provider: "lmstudio", model: "legacy-no-provider" }
    ]);
  });

  it("seeds the chat model while nothing is checked", () => {
    expect(catalogModelOptions({ provider: "lmstudio", defaultModel: "local" })).toEqual([
      { provider: "lmstudio", model: "local" }
    ]);
    expect(catalogModelOptions({})).toEqual([]);
  });

  it("offers no model while no provider is chosen", () => {
    expect(catalogModelOptions({ defaultModel: "local" })).toEqual([]);
    expect(catalogModelOptions({ enabledModels: [{ model: "orphan" }] })).toEqual([]);
  });

  it("groups by provider in first-seen order", () => {
    expect(
      groupModelOptions(catalogModelOptions(settings)).map(([id, list]) => [id, list.length])
    ).toEqual([
      ["lmstudio", 2],
      ["openrouter", 1]
    ]);
  });

  it("drops the checked models a live listing proves gone, keeping the setting as it is", () => {
    const gone = [
      { provider: "openrouter", model: "vendor/small" },
      { provider: "lmstudio", model: "not-checked" }
    ];
    expect(catalogModelOptions(settings, gone)).toEqual([
      { provider: "lmstudio", model: "qwen3.6-35b" },
      { provider: "lmstudio", model: "legacy-no-provider" }
    ]);
    expect(catalogModelOptions(settings, [])).toEqual(catalogModelOptions(settings));
    expect(
      catalogModelOptions({ provider: "lmstudio", defaultModel: "local" }, [
        { provider: "lmstudio", model: "local" }
      ])
    ).toEqual([]);
  });

  it("reads a role pick against the catalog", () => {
    expect(resolveRoleCatalogModelChoice("", "", settings)).toEqual({ kind: "sameAsChat" });
    expect(resolveRoleCatalogModelChoice("openrouter", "  ", settings)).toEqual({
      kind: "sameAsChat"
    });
    expect(resolveRoleCatalogModelChoice("", "qwen3.6-35b", settings)).toEqual({
      kind: "catalog",
      entry: { provider: "lmstudio", model: "qwen3.6-35b" }
    });
    expect(resolveRoleCatalogModelChoice("openrouter", "vendor/small", settings)).toEqual({
      kind: "catalog",
      entry: { provider: "openrouter", model: "vendor/small" }
    });
    // A saved id the catalog no longer lists stays visible instead of reading as "Same as chat".
    expect(resolveRoleCatalogModelChoice("ollama", "qwen3.6-35b", settings)).toEqual({
      kind: "unlisted",
      provider: "ollama",
      model: "qwen3.6-35b"
    });
  });
});

describe("catalogInputsChanged", () => {
  const read = {
    provider: "p",
    defaultModel: "m",
    enabledModels: [{ provider: "p", model: "m" }],
    theme: "dark"
  };

  it("ignores keys the catalog does not read", () => {
    expect(catalogInputsChanged(read, { ...read, theme: "light" })).toBe(false);
  });

  it("sees a provider, default model or checked-model change", () => {
    expect(catalogInputsChanged(read, { ...read, provider: "q" })).toBe(true);
    expect(catalogInputsChanged(read, { ...read, defaultModel: "n" })).toBe(true);
    expect(catalogInputsChanged(read, { ...read, enabledModels: [] })).toBe(true);
  });

  it("reads again while nothing has been read", () => {
    expect(catalogInputsChanged(null, { theme: "light" })).toBe(true);
  });
});

describe("withOwnModel", () => {
  const listed = [
    { provider: "lmstudio", model: "qwen-7b", providerLabel: "LM Studio" },
    { provider: "openai", model: "gpt-x", providerLabel: "OpenAI" }
  ];

  it("leaves a list that already holds the chat's model alone", () => {
    expect(withOwnModel(listed, { provider: "openai", model: "gpt-x" })).toEqual(listed);
  });

  it("adds the chat's own model to its provider's group, label kept", () => {
    const next = withOwnModel(listed, { provider: "lmstudio", model: "qwen-72b-instruct" });
    expect(next.map((option) => option.model)).toEqual(["qwen-7b", "qwen-72b-instruct", "gpt-x"]);
    expect(next[1]?.providerLabel).toBe("LM Studio");
  });

  it("starts a group for a provider the list lacks", () => {
    const next = withOwnModel(listed, { provider: "ollama", model: "llama" });
    expect(next.at(-1)).toEqual({ provider: "ollama", model: "llama" });
  });

  it("leads the picker with the chat's provider and puts not-loaded models last, stably", () => {
    const options = [
      { provider: "openrouter", model: "vendor/small" },
      { provider: "lmstudio", model: "a", loaded: false },
      { provider: "lmstudio", model: "b", loaded: true },
      { provider: "lmstudio", model: "c" },
      { provider: "ollama", model: "x", loaded: false }
    ];
    expect(orderedForPicker(options, "lmstudio").map((o) => o.model)).toEqual([
      "b",
      "c",
      "a",
      "vendor/small",
      "x"
    ]);
    expect(orderedForPicker(options, "").map((o) => o.model)).toEqual([
      "vendor/small",
      "b",
      "c",
      "a",
      "x"
    ]);
  });
});
