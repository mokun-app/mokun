/**
 * Phase 5 provenance: folder refs become numbered sources; local sources come
 * from knowledge / analysis results; attachments accept non-numeric units.
 */
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { documentSource, documentSourceUrl } from "../../../tools/document/citation-source.js";
import { resolveAttachmentCitations } from "./attachment-citations.js";
import { extractWebCitations } from "./citations.js";

const workbook = "/Users/dev/Projekt/Lizenzen.xlsx";
const report = "/Users/dev/Projekt/Bericht.pdf";

describe("local citation sources", () => {
  it("encodes PDF pages as #page and every other anchor as #ref", () => {
    expect(documentSourceUrl(report, "p=4")).toBe(`${pathToFileURL(report)}#page=4`);
    const url = documentSourceUrl(workbook, "Kosten!A5:F5");
    expect(url).toBe(`${pathToFileURL(workbook)}#ref=Kosten!A5%3AF5`);
    expect(documentSource(workbook, "Kosten!A5:F5", "Lizenzkosten · 13,800.00 €").title).toBe(
      "Lizenzen.xlsx · Kosten!A5:F5"
    );
  });

  it("extracts sources from knowledge hits and analysed files", () => {
    const knowledge = JSON.stringify({
      success: true,
      results: [
        {
          fileLink: pathToFileURL(workbook).toString(),
          ref: "Lizenzen.xlsx#Kosten!A4:F8",
          text: "Kosten!A5:F5 · …"
        }
      ]
    });
    expect(extractWebCitations("search_project_knowledge", knowledge)).toEqual([
      expect.objectContaining({
        url: documentSourceUrl(workbook, "Kosten!A4:F8"),
        title: "Lizenzen.xlsx · Kosten!A4:F8"
      })
    ]);
    const analysis = JSON.stringify({ success: true, analyzedFile: workbook });
    expect(extractWebCitations("run_analysis", analysis)).toEqual([
      { url: pathToFileURL(workbook).toString(), title: "Lizenzen.xlsx" }
    ]);
    expect(
      extractWebCitations(
        "run_analysis",
        JSON.stringify({ success: true, analyzedFile: "uploads/a.csv" })
      )
    ).toEqual([]);
  });
});

describe("folder ref markers", () => {
  const turn = [documentSource(workbook, "Kosten!A5:F5"), documentSource(report, "p=1")].map(
    (s) => ({
      url: s.url,
      title: s.title
    })
  );

  it("numbers a cited folder file: same source reuses its number, a new anchor is appended", () => {
    const { text, citations } = resolveAttachmentCitations(
      "Lizenzkosten 13.800 € [Lizenzen.xlsx · Kosten!A5:F5], Vorjahr [Lizenzen.xlsx#Kosten!B5] und Bericht [Bericht.pdf S. 1].",
      [],
      turn
    );
    expect(text).toBe("Lizenzkosten 13.800 € [1], Vorjahr [3] und Bericht [2].");
    expect(citations).toEqual([
      { url: documentSourceUrl(workbook, "Kosten!B5"), title: "Lizenzen.xlsx · Kosten!B5" }
    ]);
  });

  it("never invents a source for a file the turn did not read, and leaves markdown links alone", () => {
    const input = "Siehe [Fremd.xlsx · A1] und [Lizenzen.xlsx](file:///x).";
    expect(resolveAttachmentCitations(input, [], turn).text).toBe(input);
  });

  it("attachments accept sheet refs; legacy unit words stay page numbers", () => {
    const { text, citations } = resolveAttachmentCitations(
      "Wert [A1 Kosten!C14], Folie [A1 Folie 7], Seite [A1 p. 3].",
      [{ label: "A1", filename: "Deck.xlsx", path: "/tmp/Deck.xlsx" }],
      []
    );
    expect(text).toBe("Wert [1], Folie [2], Seite [3].");
    expect(citations.map((c) => c.title)).toEqual([
      "Deck.xlsx · Kosten!C14",
      "Deck.xlsx · 7",
      "Deck.xlsx · 3"
    ]);
  });
});
