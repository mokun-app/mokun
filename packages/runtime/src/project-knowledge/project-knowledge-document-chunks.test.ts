import { describe, expect, it } from "vitest";
import { documentDateRange } from "./project-knowledge-document-chunks.js";

describe("documentDateRange", () => {
  it("reads ISO and day-first dotted dates in any script's text", () => {
    for (const lead of ["Rechnung vom", "請求書の日付", "Счёт от"]) {
      expect(documentDateRange(`${lead} 2025-03-31 und 05.01.2024`)).toEqual({
        from: "2024-01-05",
        to: "2025-03-31"
      });
    }
  });

  it("reads a slash date only when one part above 12 names the day", () => {
    expect(documentDateRange("13/02/2024 and 02/14/2025")).toEqual({
      from: "2024-02-13",
      to: "2025-02-14"
    });
    expect(documentDateRange("03/04/2024")).toBeNull();
  });
});
