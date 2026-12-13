import { describe, expect, it } from "vitest";

import {
  endsInOpenQuotation,
  truncatedQuoteArguments,
  truncatedQuoteNotes
} from "./truncated-quote.js";

describe("text cut off at a straight quote", () => {
  it("sees a value that ends inside an opened quotation, in any quoting style", () => {
    // Live eval 2026-10-07: `Blatt „Übersicht" maßgeblich` arrived as `… Blatt „Übersicht`.
    expect(endsInOpenQuotation("Planwert im IT-Budget 2026, Blatt „Übersicht")).toBe(true);
    expect(endsInOpenQuotation("He called it “the plan")).toBe(true);
    expect(endsInOpenQuotation("Il a dit « bonjour")).toBe(true);
    expect(endsInOpenQuotation("見出し「概要")).toBe(true);
  });

  it("leaves closed quotations, apostrophes and plain text alone", () => {
    expect(endsInOpenQuotation("Blatt „Übersicht“ maßgeblich")).toBe(false);
    expect(endsInOpenQuotation("Blatt „Übersicht“")).toBe(false);
    expect(endsInOpenQuotation("Arkusz „Przegląd”")).toBe(false);
    expect(endsInOpenQuotation("He called it “the plan”")).toBe(false);
    expect(endsInOpenQuotation("Er sagte »ja« und ging")).toBe(false);
    expect(endsInOpenQuotation("Wie geht’s? Das ist Max’ Auto")).toBe(false);
    // A long text after the mark is no cut-off quotation.
    expect(endsInOpenQuotation(`„${"sehr langer Absatz ohne Ende ".repeat(4)}`)).toBe(false);
  });

  it("notes the path of every cut argument, at any depth", () => {
    const notes = truncatedQuoteNotes({
      path: "Entscheidungsvorlage.docx",
      ops: [
        { op: "replace_text", find: "Blatt „Übersicht", replace: "Blatt „Übersicht“ maßgeblich" }
      ]
    });
    expect(truncatedQuoteArguments(notes)).toEqual(["ops/0/find"]);
  });
});
