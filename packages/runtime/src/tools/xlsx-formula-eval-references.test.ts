import { describe, expect, it } from "vitest";

import { formulaReferencesCell } from "./xlsx-formula-eval.js";

describe("formulaReferencesCell", () => {
  it("finds the target inside a range or as a single ref", () => {
    expect(formulaReferencesCell("SUM(B2:H2)", "Umsatz", 2, 8)).toBe(true);
    expect(formulaReferencesCell("=H2*2", "Umsatz", 2, 8)).toBe(true);
    expect(formulaReferencesCell("SUM($B$2:$G$2)", "Umsatz", 2, 8)).toBe(false);
  });

  it("ignores other sheets, string literals and function names", () => {
    expect(formulaReferencesCell("SUM(Plan!B2:H2)", "Umsatz", 2, 8)).toBe(false);
    expect(formulaReferencesCell("SUM('Umsatz'!B2:H2)", "Umsatz", 2, 8)).toBe(true);
    expect(formulaReferencesCell('CONCAT("H2", A1)', "Umsatz", 2, 8)).toBe(false);
    expect(formulaReferencesCell("LOG10(B5)", "Umsatz", 10, 336)).toBe(false);
  });
});
