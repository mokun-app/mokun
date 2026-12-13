import { describe, expect, it } from "vitest";

import { hasUnshiftedReference, shiftFormula, type StructuralShift } from "./xlsx-formula-shift.js";

const insertCol = (at: number, count = 1): StructuralShift => ({
  axis: "col",
  kind: "insert",
  at,
  count
});
const deleteCol = (at: number, count = 1): StructuralShift => ({
  axis: "col",
  kind: "delete",
  at,
  count
});
const insertRow = (at: number, count = 1): StructuralShift => ({
  axis: "row",
  kind: "insert",
  at,
  count
});
const deleteRow = (at: number, count = 1): StructuralShift => ({
  axis: "row",
  kind: "delete",
  at,
  count
});

const here = (formula: string, shift: StructuralShift) =>
  shiftFormula(formula, "Umsatz", "Umsatz", shift);

describe("shiftFormula — insert", () => {
  it("moves references at or after the insert point", () => {
    expect(here("B2+C2", insertCol(3))).toBe("B2+D2");
    expect(here("B2+C2", insertCol(2))).toBe("C2+D2");
    expect(here("A5", insertRow(5, 2))).toBe("A7");
    expect(here("A4", insertRow(5, 2))).toBe("A4");
  });

  it("grows a range that straddles the insert point", () => {
    expect(here("SUM(B2:G2)", insertCol(3))).toBe("SUM(B2:H2)");
    expect(here("SUM(B2:B9)", insertRow(5, 3))).toBe("SUM(B2:B12)");
  });

  it("does not grow a range when the insert is directly after its last cell", () => {
    expect(here("SUM(B2:G2)", insertCol(8))).toBe("SUM(B2:G2)");
    expect(here("SUM(B2:B9)", insertRow(10))).toBe("SUM(B2:B9)");
  });

  it("moves a whole range that starts at or after the insert point", () => {
    expect(here("SUM(B2:G2)", insertCol(2))).toBe("SUM(C2:H2)");
    expect(here("SUM(D2:E2)", insertCol(2))).toBe("SUM(E2:F2)");
  });

  it("leaves the other axis alone", () => {
    expect(here("SUM(B2:G2)", insertRow(1))).toBe("SUM(B3:G3)");
    expect(here("B2", insertRow(5))).toBe("B2");
  });

  it("shifts absolute markers and keeps them", () => {
    expect(here("$B$2*C$3+$D4", insertCol(3))).toBe("$B$2*D$3+$E4");
    expect(here("$B$2:$G$2", insertRow(2))).toBe("$B$3:$G$3");
  });

  it("keeps the case of lower-case column letters", () => {
    expect(here("sum(b2:g2)", insertCol(3))).toBe("sum(b2:h2)");
  });
});

describe("shiftFormula — delete", () => {
  it("moves references behind the deleted band", () => {
    expect(here("D2", deleteCol(2))).toBe("C2");
    expect(here("A9", deleteRow(3, 2))).toBe("A7");
    expect(here("A2", deleteRow(3, 2))).toBe("A2");
  });

  it("turns a reference into a deleted cell into #REF!", () => {
    expect(here("B2+C2", deleteCol(3))).toBe("B2+#REF!");
    expect(here("A3*2", deleteRow(2, 3))).toBe("#REF!*2");
  });

  it("shrinks a range that loses cells", () => {
    expect(here("SUM(B2:G2)", deleteCol(3))).toBe("SUM(B2:F2)");
    expect(here("SUM(B2:G2)", deleteCol(2, 2))).toBe("SUM(B2:E2)");
    expect(here("SUM(B2:G2)", deleteCol(6, 5))).toBe("SUM(B2:E2)");
    expect(here("SUM(C2:D2)", deleteCol(2, 2))).toBe("SUM(B2:B2)");
  });

  it("turns a range whose cells are all deleted into #REF!", () => {
    expect(here("SUM(C2:D2)", deleteCol(2, 4))).toBe("SUM(#REF!)");
    expect(here("SUM(B5:B6)", deleteRow(5, 2))).toBe("SUM(#REF!)");
  });
});

describe("shiftFormula — sheets", () => {
  it("shifts references from other sheets into the edited sheet", () => {
    expect(shiftFormula("Umsatz!H2*2", "Plan", "Umsatz", insertCol(3))).toBe("Umsatz!I2*2");
    expect(shiftFormula("'Mein Blatt'!A1:B2", "Plan", "Mein Blatt", insertRow(2))).toBe(
      "'Mein Blatt'!A1:B3"
    );
    expect(shiftFormula("'Bob''s'!C1", "Plan", "Bob's", insertCol(1))).toBe("'Bob''s'!D1");
  });

  it("matches sheet names regardless of case", () => {
    expect(shiftFormula("umsatz!H2", "Plan", "Umsatz", insertCol(3))).toBe("umsatz!I2");
  });

  it("leaves references to other sheets alone, and unqualified ones on another sheet", () => {
    expect(shiftFormula("Plan!H2", "Umsatz", "Umsatz", insertCol(3))).toBe("Plan!H2");
    expect(shiftFormula("H2", "Plan", "Umsatz", insertCol(3))).toBe("H2");
    expect(shiftFormula("Plan!H2+H2", "Umsatz", "Umsatz", insertCol(3))).toBe("Plan!H2+I2");
  });

  it("keeps the sheet qualifier on a deleted reference", () => {
    expect(shiftFormula("Umsatz!B2+1", "Plan", "Umsatz", deleteCol(2))).toBe("Umsatz!#REF!+1");
  });

  it("treats a defined name's unqualified references as belonging to no sheet", () => {
    expect(shiftFormula("A1+Umsatz!A1", undefined, "Umsatz", insertCol(1))).toBe("A1+Umsatz!B1");
  });

  it("leaves 3-D and external references alone", () => {
    expect(shiftFormula("SUM(Jan:Dez!B2)", "Umsatz", "Umsatz", insertCol(1))).toBe(
      "SUM(Jan:Dez!B2)"
    );
    expect(shiftFormula("[1]Umsatz!B2", "Plan", "Umsatz", insertCol(1))).toBe("[1]Umsatz!B2");
    expect(shiftFormula("SUM(Jan:Dez!B2)", "Plan", "Dez", insertCol(1))).toBe("SUM(Jan:Dez!B2)");
  });

  it("names formulas that keep a multi-sheet or external reference", () => {
    expect(hasUnshiftedReference("SUM(Jan:Dez!B2)")).toBe(true);
    expect(hasUnshiftedReference("SUM('Jan 1:Dez 1'!B2)")).toBe(true);
    expect(hasUnshiftedReference("[1]Plan!A1*2")).toBe(true);
    expect(hasUnshiftedReference("SUM(B2:G2)+Plan!A1")).toBe(false);
    expect(hasUnshiftedReference("'Bob''s'!A1:B2")).toBe(false);
  });
});

describe("shiftFormula — whole rows and columns", () => {
  it("shifts whole-column references on a column edit only", () => {
    expect(here("SUM(B:B)", insertCol(2))).toBe("SUM(C:C)");
    expect(here("SUM(B:D)", insertCol(3))).toBe("SUM(B:E)");
    expect(here("SUM(B:B)", insertRow(2))).toBe("SUM(B:B)");
    expect(here("SUM(B:D)", deleteCol(2))).toBe("SUM(B:C)");
    expect(here("SUM(B:B)", deleteCol(2))).toBe("SUM(#REF!)");
  });

  it("shifts whole-row references on a row edit only", () => {
    expect(here("SUM(2:2)", insertRow(2))).toBe("SUM(3:3)");
    expect(here("SUM(2:5)", insertRow(3))).toBe("SUM(2:6)");
    expect(here("SUM(2:2)", insertCol(1))).toBe("SUM(2:2)");
    expect(here("SUM($2:$4)", deleteRow(3))).toBe("SUM($2:$3)");
  });
});

describe("shiftFormula — text that only looks like a reference", () => {
  it("ignores string literals, with doubled quotes inside", () => {
    expect(here('IF(B2="A1","B2 ""C2""",C2)', insertCol(2))).toBe('IF(C2="A1","B2 ""C2""",D2)');
  });

  it("ignores function names that end in digits", () => {
    expect(here("LOG10(B2)+ATAN2(C2,D2)", insertCol(2))).toBe("LOG10(C2)+ATAN2(D2,E2)");
    expect(here("log10(B2)", insertCol(2))).toBe("log10(C2)");
  });

  it("leaves structured table references as they are", () => {
    expect(here("SUM(Tabelle1[Jan])+B2", insertCol(1))).toBe("SUM(Tabelle1[Jan])+C2");
    expect(here("Tabelle1[[#This Row],[B2]]", insertCol(1))).toBe("Tabelle1[[#This Row],[B2]]");
  });

  it("ignores numbers, defined names and column names longer than three letters", () => {
    expect(here("1.5*B2+Gesamt2024", insertCol(1))).toBe("1.5*C2+Gesamt2024");
    expect(here("ABCD1+1E5", insertCol(1))).toBe("ABCD1+1E5");
  });

  it("returns a formula without references untouched", () => {
    expect(here("NOW()", insertCol(1))).toBe("NOW()");
    expect(here("", insertCol(1))).toBe("");
  });
});
