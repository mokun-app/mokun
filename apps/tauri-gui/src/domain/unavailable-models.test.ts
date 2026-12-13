import { describe, expect, it } from "vitest";
import { readModelChoices } from "./unavailable-models.js";

describe("readModelChoices", () => {
  it("keeps a known pause reason and drops an unknown one", () => {
    const choices = readModelChoices([
      { provider: "anthropic", model: "m1", providerLabel: "Anthropic", paused: "keyRejected" },
      { provider: "anthropic", model: "m2", paused: "somethingNew" },
      { provider: "openrouter", model: "m3" }
    ]);
    expect(choices?.map((choice) => choice.paused)).toEqual(["keyRejected", undefined, undefined]);
    expect(choices?.[0]).not.toHaveProperty("loaded");
  });

  it("answers null when the field is absent", () => {
    expect(readModelChoices(undefined)).toBeNull();
  });
});
