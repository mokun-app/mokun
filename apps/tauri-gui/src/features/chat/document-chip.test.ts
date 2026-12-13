import { describe, expect, it } from "vitest";
import { documentChipIcon, documentChipSubtitle, middleTruncate } from "./document-chip.js";

describe("document chip policy (Swift AttachedDocumentChip)", () => {
  it("maps extensions onto the Swift symbol families", () => {
    expect(documentChipIcon("Umsatz.CSV")).toBe("table");
    expect(documentChipIcon("deck.pptx")).toBe("presentation-chart");
    expect(documentChipIcon("book.epub")).toBe("book-open");
    expect(documentChipIcon("paper.pdf")).toBe("file-text");
    expect(documentChipIcon("README")).toBe("file-text");
  });

  it("formats the chars-read subtitle", () => {
    expect(documentChipSubtitle(undefined)).toBe("Attached document");
    expect(documentChipSubtitle(0)).toBe("Attached document");
    expect(documentChipSubtitle(812)).toBe("812 chars read");
    expect(documentChipSubtitle(4_999)).toBe("4k chars read");
  });

  it("truncates long names in the middle, keeping the extension", () => {
    expect(middleTruncate("short.csv")).toBe("short.csv");
    const cut = middleTruncate("Umsatzanzeige_DE00000000000000000000_20260903.csv");
    expect([...cut]).toHaveLength(22);
    expect(cut.endsWith("903.csv")).toBe(true);
    expect(cut.startsWith("Umsatzanzei")).toBe(true);
    expect(cut).toContain("…");
  });
});
