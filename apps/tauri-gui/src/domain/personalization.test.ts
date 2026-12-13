import { describe, expect, it } from "vitest";
import {
  applyPersonalization,
  personalizationSupported,
  readPersonalization,
  PERSONALIZATION_TEXT_LIMIT
} from "./personalization.js";

describe("readPersonalization", () => {
  it("reads what the runtime reports and invents no defaults for an older runtime", () => {
    expect(readPersonalization({ memory: 1 })).toEqual({
      length: null,
      tone: null,
      structure: null,
      emoji: null,
      language: "auto",
      preferredName: "",
      aboutUser: "",
      responseInstructions: "",
      memory: false
    });
    expect(
      readPersonalization({
        answerLength: "brief",
        answerTone: "warm",
        answerStructure: false,
        answerEmoji: true,
        answerLanguage: "de",
        preferredName: "  Mira ",
        aboutUser: "A",
        responseInstructions: "B",
        chatSpaceMemoryEnabled: true
      })
    ).toEqual({
      length: "brief",
      tone: "warm",
      structure: false,
      emoji: true,
      language: "de",
      preferredName: "Mira",
      aboutUser: "A",
      responseInstructions: "B",
      memory: true
    });
  });

  it("drops values outside the contract", () => {
    const value = readPersonalization({ answerLength: "huge", answerTone: 3, answerLanguage: " " });
    expect(value.length).toBeNull();
    expect(value.tone).toBeNull();
    expect(value.language).toBe("auto");
  });
});

describe("applyPersonalization", () => {
  it("folds a patch into the record and leaves other keys alone", () => {
    const next = applyPersonalization(
      { theme: "dark", answerTone: "warm" },
      { length: "thorough", memory: true }
    );
    expect(next).toEqual({
      theme: "dark",
      answerTone: "warm",
      answerLength: "thorough",
      chatSpaceMemoryEnabled: true
    });
  });

  it("caps free text at the contract length", () => {
    const next = applyPersonalization(
      {},
      { aboutUser: "x".repeat(PERSONALIZATION_TEXT_LIMIT + 50) }
    );
    expect((next.aboutUser as string).length).toBe(PERSONALIZATION_TEXT_LIMIT);
  });
});

describe("personalizationSupported", () => {
  it("is true once any answer field is present, not for the memory setting alone", () => {
    expect(personalizationSupported({ chatSpaceMemoryEnabled: true })).toBe(false);
    expect(personalizationSupported({ answerTone: "warm" })).toBe(true);
    expect(personalizationSupported(null)).toBe(false);
  });
});
