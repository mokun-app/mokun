import { describe, expect, it } from "vitest";

import { resolveUserInputStepAnswer } from "./user-input-answer.js";

const options = [
  { id: "a", label: "Alpha" },
  { id: "b", label: "Beta" },
  { id: "c", label: "Gamma" }
];

describe("resolveUserInputStepAnswer", () => {
  it("composes a multi-select answer from the ticked labels in option order", () => {
    const result = resolveUserInputStepAnswer(
      { options, multiSelect: true },
      { answer: "ignored", optionIds: ["c", "a"] }
    );
    expect(result).toEqual({
      ok: true,
      value: { answer: "Alpha, Gamma", optionIds: ["a", "c"] }
    });
  });

  it("appends the typed text and reports it separately", () => {
    const result = resolveUserInputStepAnswer(
      { options, multiSelect: true },
      { optionIds: ["b"], customText: "  and something else  " }
    );
    expect(result).toEqual({
      ok: true,
      value: {
        answer: "Beta; and something else",
        optionIds: ["b"],
        customText: "and something else"
      }
    });
  });

  it("drops ids the step does not offer", () => {
    const result = resolveUserInputStepAnswer(
      { options, multiSelect: true },
      { optionIds: ["zzz", "b"] }
    );
    expect(result).toEqual({ ok: true, value: { answer: "Beta", optionIds: ["b"] } });
  });

  it("refuses an empty multi-select answer", () => {
    const result = resolveUserInputStepAnswer(
      { options, multiSelect: true },
      { answer: " ", optionIds: ["zzz"] }
    );
    expect(result.ok).toBe(false);
  });

  it("accepts typed text alone on a multi-select step", () => {
    const result = resolveUserInputStepAnswer(
      { options, multiSelect: true },
      { answer: "my own", customText: "my own" }
    );
    expect(result).toEqual({ ok: true, value: { answer: "my own" } });
  });

  it("keeps the single-choice shape: client label and the id", () => {
    expect(resolveUserInputStepAnswer({ options }, { answer: "Beta", optionId: "b" })).toEqual({
      ok: true,
      value: { answer: "Beta", optionId: "b" }
    });
    expect(resolveUserInputStepAnswer({ options }, { optionId: "b" })).toEqual({
      ok: true,
      value: { answer: "Beta", optionId: "b" }
    });
  });

  it("keeps one id on a single-select step and drops an unknown optionId", () => {
    expect(resolveUserInputStepAnswer({ options }, { optionIds: ["c", "a"] })).toEqual({
      ok: true,
      value: { answer: "Alpha", optionId: "a" }
    });
    expect(resolveUserInputStepAnswer({ options }, { answer: "Beta", optionId: "nope" })).toEqual({
      ok: true,
      value: { answer: "Beta" }
    });
  });

  it("passes typed answers through untouched", () => {
    expect(resolveUserInputStepAnswer({ options }, { answer: "something custom" })).toEqual({
      ok: true,
      value: { answer: "something custom" }
    });
    expect(resolveUserInputStepAnswer({ options: [] }, { answer: "" })).toEqual({
      ok: true,
      value: { answer: "" }
    });
  });

  it.each(["a", "数", "ж", "👨‍👩‍👧"])(
    "cuts an over-long typed answer at a grapheme and tells the model (%s)",
    (unit) => {
      const result = resolveUserInputStepAnswer(
        { options, multiSelect: true },
        { optionIds: ["a"], customText: unit.repeat(5_000) }
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      const text = result.value.customText ?? "";
      expect(text).toContain("more characters were cut");
      expect(text.startsWith(unit)).toBe(true);
      expect(text.split("\n[")[0]!.endsWith(unit)).toBe(true);
    }
  );

  it("passes a typed answer within the bound unchanged", () => {
    const result = resolveUserInputStepAnswer(
      { options, multiSelect: true },
      { optionIds: ["a"], customText: "数".repeat(1_000) }
    );
    expect(result).toMatchObject({ ok: true, value: { customText: "数".repeat(1_000) } });
  });
});
