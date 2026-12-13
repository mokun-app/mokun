import { describe, expect, it } from "vitest";

import { globalMatchRanges } from "./global-search-match.js";

function slices(query: string, field: string): string[] {
  return globalMatchRanges(query, field).map(([start, end]) => field.slice(start, end));
}

describe("globalMatchRanges", () => {
  it("marks every whole-query occurrence, case-insensitively", () => {
    expect(globalMatchRanges("tom", "Tomato and tomorrow")).toEqual([
      [0, 3],
      [11, 14]
    ]);
  });

  it("falls back to the single words when the phrase does not occur", () => {
    expect(slices("planner garden", "Garden Planner")).toEqual(["Garden", "Planner"]);
  });

  it("merges overlapping and touching spans", () => {
    expect(globalMatchRanges("aa aaa", "aaaa")).toEqual([[0, 4]]);
  });

  it("maps folded offsets back through accents and length-changing folds", () => {
    expect(slices("steuererklarung", "Meine Steuererklärung 2026")).toEqual(["Steuererklärung"]);
    expect(slices("strasse", "Hauptstraße 5")).toEqual(["straße"]);
    // The match ends inside the stretched ß: the span takes it whole.
    expect(slices("hauptstras", "Hauptstraße 5")).toEqual(["Hauptstraß"]);
    expect(slices("UBERSICHT", "Übersicht.xlsx")).toEqual(["Übersicht"]);
  });

  it("matches non-Latin scripts by UTF-16 offsets", () => {
    expect(globalMatchRanges("認証", "ユーザー認証フロー")).toEqual([[4, 6]]);
    expect(slices("отчёт", "Годовой ОТЧЁТ 2026")).toEqual(["ОТЧЁТ"]);
    // Astral characters count two UTF-16 units.
    expect(globalMatchRanges("流程", "😀 流程")).toEqual([[3, 5]]);
  });

  it("returns nothing for a blank query, a missing field or no match", () => {
    expect(globalMatchRanges("  ", "anything")).toEqual([]);
    expect(globalMatchRanges("x", undefined)).toEqual([]);
    expect(globalMatchRanges("orchard", "Garden Planner")).toEqual([]);
  });
});
