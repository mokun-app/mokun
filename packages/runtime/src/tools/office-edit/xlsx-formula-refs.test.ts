import { describe, expect, it } from "vitest";

import { formulaInputs, type FormulaScope } from "./xlsx-formula-refs.js";

const names: Record<string, string> = {
  fixed: "Data!$A$2:$A$4",
  columns: "Data!$A:$C",
  left: "Data!A1",
  pinnedColumn: "Data!$A1",
  pinnedRow: "Data!A$1",
  wrapper: "left*2"
};
const scope: FormulaScope = {
  sheets: new Set(["data", "sheet1", "sheet3", "q1", "q3"]),
  definedName: (name) => names[name]
};

describe("formulaInputs", () => {
  it("resolves a defined name with absolute references", () => {
    expect(formulaInputs("SUM(fixed)", "Data", scope)).toEqual([
      { sheet: "data", r1: 2, r2: 4, c1: 1, c2: 1 }
    ]);
    expect(formulaInputs("SUM(columns)", "Data", scope)).toHaveLength(1);
  });

  // A relative name reads a different cell from every cell that uses it.
  it.each(["left", "pinnedColumn", "pinnedRow", "wrapper"])(
    "cannot tell what the relative name %s reads",
    (name) => {
      expect(formulaInputs(`${name}+1`, "Data", scope)).toBeNull();
    }
  );

  it.each([
    "SUM(Sheet1:Sheet3!A1)",
    "SUM(Q1:Q3!A1)",
    "SUM('Sheet1:Sheet3'!A1)",
    "SUM(Sheet1!A1:Sheet1!A3)"
  ])("cannot tell what %s reads", (formula) => {
    expect(formulaInputs(formula, "Data", scope)).toBeNull();
  });
});
