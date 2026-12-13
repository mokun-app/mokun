import { describe, expect, it } from "vitest";
import {
  FOLLOW_UPS_MAX,
  followUpsFromArgs,
  followUpsToolPresentationFields,
  normalizeFollowUps
} from "./follow-ups.js";

describe("normalizeFollowUps", () => {
  it("accepts an array, a JSON-stringified array and one prompt per line", () => {
    const expected = ["Zeig mir die Alternative", "Und was kostet das?"];
    expect(normalizeFollowUps(expected)).toEqual(expected);
    expect(normalizeFollowUps(JSON.stringify(expected))).toEqual(expected);
    expect(normalizeFollowUps(`${expected[0]}\n${expected[1]}`)).toEqual(expected);
  });

  it("trims, flattens whitespace and drops empties and non-strings", () => {
    expect(
      normalizeFollowUps(["  Mehr\n  Details \t bitte ", "", "   ", 42, null, { a: 1 }])
    ).toEqual(["Mehr Details bitte"]);
  });

  it("deduplicates case-insensitively and keeps the first spelling", () => {
    expect(normalizeFollowUps(["Weiter?", "weiter?", "WEITER?", "Anders"])).toEqual([
      "Weiter?",
      "Anders"
    ]);
  });

  it("caps the count and each prompt without splitting a grapheme", () => {
    const many = Array.from({ length: 9 }, (_, index) => `Frage ${index}`);
    expect(normalizeFollowUps(many)).toHaveLength(FOLLOW_UPS_MAX);
    const long = `${"ä".repeat(119)}👨‍👩‍👧 und mehr`;
    const [cut] = normalizeFollowUps([long]);
    expect(cut!.length).toBeLessThanOrEqual(120);
    expect(Array.from(cut!).every((char) => char !== "�")).toBe(true);
    expect(cut!.endsWith("‍")).toBe(false);
  });

  it("strips a list marker the model put in front of a prompt", () => {
    expect(normalizeFollowUps("1. Erste\n- Zweite\n• Dritte\n3) Vierte")).toEqual([
      "Erste",
      "Zweite",
      "Dritte",
      "Vierte"
    ]);
    expect(normalizeFollowUps("2024 war gut")).toEqual(["2024 war gut"]);
  });

  it("ignores a malformed JSON array and reads the text as lines", () => {
    expect(normalizeFollowUps('["offen", ')).toEqual(['["offen",']);
  });
});

describe("followUpsFromArgs", () => {
  it("is undefined without a usable suggestion", () => {
    expect(followUpsFromArgs({})).toBeUndefined();
    expect(followUpsFromArgs({ suggestions: ["", "  "] })).toBeUndefined();
    expect(followUpsFromArgs({ suggestions: 7 })).toBeUndefined();
  });

  it("builds the wire shape", () => {
    expect(followUpsFromArgs({ suggestions: ["Mehr?"] })).toEqual({ suggestions: ["Mehr?"] });
  });
});

describe("followUpsToolPresentationFields", () => {
  it("adds followUps for suggest_followups only", () => {
    expect(
      followUpsToolPresentationFields("suggest_followups", { suggestions: ["A", "B"] })
    ).toEqual({
      followUps: { suggestions: ["A", "B"] }
    });
    expect(followUpsToolPresentationFields("draft_email", { suggestions: ["A"] })).toEqual({});
    expect(followUpsToolPresentationFields("suggest_followups", {})).toEqual({});
  });
});
