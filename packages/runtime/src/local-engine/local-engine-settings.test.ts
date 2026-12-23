import { describe, expect, it } from "vitest";

import { modelChoices, readModelChoices, withModelChoices } from "./local-engine-settings.js";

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
