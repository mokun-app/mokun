import { describe, expect, it } from "vitest";
import { isNewestTurnRow, readFollowUps } from "./follow-ups.js";

describe("readFollowUps", () => {
  it("keeps the trimmed non-empty suggestions", () => {
    expect(readFollowUps({ suggestions: [" Zeig mehr ", "", 4, "Und morgen?"] })).toEqual({
      suggestions: ["Zeig mehr", "Und morgen?"]
    });
  });

  it("rejects shapes without a usable suggestion", () => {
    expect(readFollowUps(undefined)).toBeUndefined();
    expect(readFollowUps({ suggestions: "Zeig mehr" })).toBeUndefined();
    expect(readFollowUps({ suggestions: ["  ", 1] })).toBeUndefined();
    expect(readFollowUps([])).toBeUndefined();
  });
});

describe("isNewestTurnRow", () => {
  const row = (id: string, role: string) => ({ id, role });

  it("is true while no user message follows the row", () => {
    const messages = [row("u1", "user"), row("a1", "assistant"), row("fu", "tool")];
    expect(isNewestTurnRow(messages, "fu")).toBe(true);
  });

  it("is false once a later user message exists", () => {
    const messages = [
      row("u1", "user"),
      row("fu", "tool"),
      row("u2", "user"),
      row("a2", "assistant")
    ];
    expect(isNewestTurnRow(messages, "fu")).toBe(false);
  });

  it("is false for an unknown row", () => {
    expect(isNewestTurnRow([row("u1", "user")], "missing")).toBe(false);
  });
});
