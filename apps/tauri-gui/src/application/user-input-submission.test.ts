import { describe, expect, it } from "vitest";
import {
  multiSelectSubmission,
  singleChoiceSubmission,
  userInputParams
} from "./user-input-submission.js";

const options = [
  { id: "a", label: "Alpha" },
  { id: "b", label: "Beta" },
  { id: "c", label: "Gamma" }
];

describe("user-input submissions", () => {
  it("answers a single choice with its label and id", () => {
    expect(singleChoiceSubmission(options[1]!)).toEqual({ answer: "Beta", optionId: "b" });
  });

  it("composes ticked options in option order, then the typed text", () => {
    expect(multiSelectSubmission(options, new Set(["c", "a"]), "  mine ")).toEqual({
      answer: "Alpha, Gamma; mine",
      optionIds: ["a", "c"],
      customText: "mine"
    });
    expect(multiSelectSubmission(options, new Set(["b"]), "")).toEqual({
      answer: "Beta",
      optionIds: ["b"]
    });
  });

  it("falls back to the typed text alone and refuses an empty selection", () => {
    expect(multiSelectSubmission(options, new Set(), " own ")).toEqual({ answer: "own" });
    expect(multiSelectSubmission(options, new Set(), "  ")).toBeNull();
  });

  it("builds resolveUserInput params without empty fields", () => {
    expect(userInputParams("q1", { answer: "x" })).toEqual({ id: "q1", answer: "x" });
    expect(
      userInputParams("q1", { answer: "A, B; t", optionIds: ["a", "b"], customText: "t" })
    ).toEqual({ id: "q1", answer: "A, B; t", optionIds: ["a", "b"], customText: "t" });
  });
});
