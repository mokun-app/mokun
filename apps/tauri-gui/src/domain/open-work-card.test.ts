import { describe, expect, it } from "vitest";
import { readOpenWorkCard } from "./open-work-card.js";

describe("readOpenWorkCard", () => {
  it("reads the runtime's card", () => {
    expect(
      readOpenWorkCard({
        heading: "Nach dieser Antwort noch offen",
        items: [{ status: "unverified", statusLabel: "nicht geprüft", text: "Prüfe das Projekt" }],
        more: "…und 2 weitere"
      })
    ).toEqual({
      heading: "Nach dieser Antwort noch offen",
      items: [{ status: "unverified", statusLabel: "nicht geprüft", text: "Prüfe das Projekt" }],
      more: "…und 2 weitere"
    });
  });

  it("drops a malformed or empty card", () => {
    expect(readOpenWorkCard(undefined)).toBeUndefined();
    expect(readOpenWorkCard({ heading: "x", items: [] })).toBeUndefined();
    expect(readOpenWorkCard({ heading: "x", items: [{ status: 1 }] })).toBeUndefined();
  });
});
