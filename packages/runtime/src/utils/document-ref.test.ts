import { describe, expect, it } from "vitest";

import {
  columnIndex,
  columnLetters,
  formatDocumentRef,
  formatRefAnchor,
  normalizeDocumentRef,
  parseDocumentRef,
  parseRangeBounds,
  parseRefAnchor
} from "./document-ref.js";

describe("document ref grammar", () => {
  it("parses every canonical anchor", () => {
    expect(parseDocumentRef("Lizenzen.xlsx#Kosten!A14:F14")).toEqual({
      file: "Lizenzen.xlsx",
      anchor: { kind: "range", sheet: "Kosten", range: "A14:F14" }
    });
    expect(parseDocumentRef("Bericht.pdf#p=4").anchor).toEqual({ kind: "page", from: 4, to: 4 });
    expect(parseDocumentRef("Bericht.pdf#p=6-4").anchor).toEqual({ kind: "page", from: 4, to: 6 });
    expect(parseDocumentRef("Deck.pptx#slide=7").anchor).toEqual({ kind: "slide", index: 7 });
    expect(parseDocumentRef("Vertrag.docx#table=2").anchor).toEqual({ kind: "table", index: 2 });
    expect(parseDocumentRef("Vertrag.docx#section=3").anchor).toEqual({
      kind: "section",
      index: 3
    });
    expect(parseDocumentRef("Call.m4a#t=00:12:30").anchor).toEqual({ kind: "time", seconds: 750 });
    expect(parseDocumentRef("Archiv.mbox#msg=17&att=1").anchor).toEqual({
      kind: "message",
      index: 17,
      attachment: 1
    });
    expect(parseDocumentRef("Bericht.pdf#offset=812").anchor).toEqual({
      kind: "offset",
      line: 812
    });
    expect(parseDocumentRef("Kosten.csv#A14").anchor).toEqual({ kind: "range", range: "A14" });
  });

  it("coerces the obvious model/user variants", () => {
    expect(parseRefAnchor("page 4")).toEqual({ kind: "page", from: 4, to: 4 });
    expect(parseRefAnchor("S.4")).toEqual({ kind: "page", from: 4, to: 4 });
    expect(parseRefAnchor("Seite 4-6")).toEqual({ kind: "page", from: 4, to: 6 });
    expect(parseRefAnchor("p. 12")).toEqual({ kind: "page", from: 12, to: 12 });
    // The unit word is not read: a numbered unit in any language is the
    // document's page — slide 7 of a deck (read-window), tables canonically.
    for (const variant of ["Folie 7", "slide 7", "diapositiva 7", "第7页", "7ページ"]) {
      expect(parseRefAnchor(variant), variant).toEqual({ kind: "page", from: 7, to: 7 });
    }
    expect(parseRefAnchor("table=2")).toEqual({ kind: "table", index: 2 });
    expect(parseRefAnchor("Plan 2026!b2:c9")).toEqual({
      kind: "range",
      sheet: "Plan 2026",
      range: "B2:C9"
    });
    expect(parseRefAnchor("'Plan 2026'!$A$1")).toEqual({
      kind: "range",
      sheet: "Plan 2026",
      range: "A1"
    });
    expect(parseRefAnchor("sheet=Kosten&range=A1:B2")).toEqual({
      kind: "range",
      sheet: "Kosten",
      range: "A1:B2"
    });
  });

  it("keeps a # inside a file name when the tail is not an anchor", () => {
    expect(parseDocumentRef("Report #3.pdf")).toEqual({ file: "Report #3.pdf", anchor: null });
    expect(parseDocumentRef("Report #3.pdf#p=2")).toEqual({
      file: "Report #3.pdf",
      anchor: { kind: "page", from: 2, to: 2 }
    });
    expect(parseDocumentRef("notes.txt")).toEqual({ file: "notes.txt", anchor: null });
  });

  it("normalizes to one canonical spelling (quoting sheets that need it)", () => {
    expect(normalizeDocumentRef("Lizenzen.xlsx#Plan 2026!a1:b2")).toBe(
      "Lizenzen.xlsx#'Plan 2026'!A1:B2"
    );
    expect(normalizeDocumentRef("Bericht.pdf#Seite 4")).toBe("Bericht.pdf#p=4");
    expect(formatDocumentRef("x.pdf", null)).toBe("x.pdf");
  });

  it("reads a quoted sheet name that holds a #, with or without a file", () => {
    for (const sheet of ["Item #", "#1", "a#b!c", "Bob's #2"]) {
      const anchor = { kind: "range" as const, sheet, range: "A2:B9" };
      for (const file of ["report #3.xlsx", "it's.xlsx", ""]) {
        const ref = file ? formatDocumentRef(file, anchor) : formatRefAnchor(anchor);
        expect(parseDocumentRef(ref), ref).toEqual({ file, anchor });
      }
    }
  });

  it("maps column letters and ranges", () => {
    expect(columnIndex("A")).toBe(1);
    expect(columnIndex("AA")).toBe(27);
    expect(columnLetters(28)).toBe("AB");
    expect(parseRangeBounds("B2:D9")).toEqual({ firstRow: 2, lastRow: 9, firstCol: 2, lastCol: 4 });
    expect(parseRangeBounds("C:D")).toMatchObject({ firstCol: 3, lastCol: 4, firstRow: 1 });
    expect(parseRangeBounds("5:9")).toMatchObject({ firstRow: 5, lastRow: 9, firstCol: 1 });
    expect(parseRangeBounds("hello")).toBeNull();
  });
});
