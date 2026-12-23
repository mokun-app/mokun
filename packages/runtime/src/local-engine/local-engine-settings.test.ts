import { describe, expect, it } from "vitest";

import {
  modelChoices,
  readModelChoices,
  withModelChoices,
  withModelFolder
} from "./local-engine-settings.js";

const ID = "acme/Finch-4B-GGUF:Q4_K_M";

describe("readModelChoices", () => {
  it("keeps what makes sense and drops the rest", () => {
    const good = {
      contextTokens: 32_768,
      tableOnDisk: false,
      idleMinutes: 0,
      temperature: 0.4,
      gpuLayers: 0,
      cacheBits: 8,
      images: false
    };
    expect(readModelChoices({ ...good, startOptions: " --threads 8 ", other: 1 })).toEqual({
      ...good,
      startOptions: "--threads 8"
    });
    expect(
      readModelChoices({
        contextTokens: 1.5,
        tableOnDisk: "no",
        idleMinutes: -1,
        temperature: Number.NaN,
        cacheBits: 4,
        startOptions: "  "
      })
    ).toEqual({});
    expect(readModelChoices(null)).toEqual({});
  });
});

describe("withModelChoices", () => {
  it("changes one model and leaves the other settings", () => {
    const before = { modelsDir: "/models", models: { other: { contextTokens: 16_384 } } };
    const after = withModelChoices(before, ID, { cacheBits: 8 });
    expect(after).toEqual({
      modelsDir: "/models",
      models: { other: { contextTokens: 16_384 }, [ID]: { cacheBits: 8 } }
    });
    expect(modelChoices(after, ID)).toEqual({ cacheBits: 8 });
    expect(withModelChoices(after, ID, {})).toEqual(before);
  });
});

describe("withModelFolder", () => {
  const STANDARD = "/home/alice/.mokun/local-models";
  const use = (...[settings, dir, as]: [object, string, "downloads" | "search" | "none"]) =>
    withModelFolder(settings, dir, as, STANDARD);

  it("adds folders without moving the place for new models", () => {
    const one = use({ useOtherAppsModels: true }, "/a", "search");
    expect(one).toEqual({ useOtherAppsModels: true, moreModelDirs: ["/a"] });
    expect(use(one, "/b", "search").moreModelDirs).toEqual(["/a", "/b"]);
    expect(use(one, "/a", "search")).toEqual(one);
    expect(use(one, STANDARD, "search")).toEqual(one);
  });

  it("keeps the former place for new models in the list", () => {
    const first = use({}, "/a", "downloads");
    expect(first).toEqual({ modelsDir: "/a", moreModelDirs: ["/a"] });
    expect(use(first, "/b", "downloads")).toEqual({
      modelsDir: "/b",
      moreModelDirs: ["/a", "/b"]
    });
    expect(use(first, STANDARD, "downloads")).toEqual({ moreModelDirs: ["/a"] });
    expect(use({ modelsDir: "/old" }, "/b", "search")).toEqual({
      modelsDir: "/old",
      moreModelDirs: ["/old", "/b"]
    });
  });

  it("goes back to the standard folder when the place for new models leaves the list", () => {
    expect(use({ modelsDir: "/a", moreModelDirs: ["/a", "/b"] }, "/a", "none")).toEqual({
      moreModelDirs: ["/b"]
    });
  });
});
