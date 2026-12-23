import { describe, expect, it } from "vitest";

import { evaluateSimpleFormula } from "./xlsx-formula-eval.js";

const lookup = () => undefined;

describe("evaluateSimpleFormula — Excel's documented results", () => {
  it.each([
    // ROUND moves halves away from zero.
    ["ROUND(2.15,1)", 2.2],
    ["ROUND(2.149,1)", 2.1],
    ["ROUND(-1.475,2)", -1.48],
    ["ROUND(1.005,2)", 1.01],
    ["ROUND(-2.5,0)", -3],
    ["ROUND(2.5,0)", 3],
    ["ROUND(21.5,-1)", 20],
    ["ROUND(-50.55,-2)", -100],
    ["ROUND(626.3,-3)", 1000],
    // ^ is left-associative and binds looser than a sign.
    ["2^3^2", 64],
    ["-2^2", 4],
    ["0-2^2", -4],
    ["2^-1", 0.5],
    ["2*3^2", 18]
  ])("%s = %d", (formula, expected) => {
    expect(evaluateSimpleFormula(formula, lookup)).toBe(expected);
  });
});

describe("evaluateSimpleFormula — blank cells, errors, precision and names", () => {
  // A1 = 4, A2 = text, everything else blank.
  const cells = (row: number, col: number): number | null | undefined =>
    col === 1 && row === 1 ? 4 : col === 1 && row === 2 ? undefined : null;
  const names = (name: string): string | undefined =>
    ({ Rate: "0.25", Values: "$A$1:$A$3", First: "$A$1", Moving: "A1", Sum: "SUM(A1)" })[name];

  it.each([
    // A blank cell reads as 0, and is left out of a function's list.
    ["B7", 0],
    ["A1+B7", 4],
    ["COUNT(B7)", 0],
    ["MIN(B7,5)", 5],
    ["ROUND(B7,2)", 0],
    // 15 significant digits, not 10 decimals.
    ["1/8000000000000", 1.25e-13],
    ["0.1+0.2-0.3", 0],
    ["Rate*A1", 1],
    ["SUM(Values)+First", 8]
  ])("%s = %d", (formula, expected) => {
    expect(evaluateSimpleFormula(formula, cells, names)).toBe(expected);
  });

  it.each([
    "MIN(0^-1,5)",
    "MAX(1/0,5)",
    "0^0",
    "A2+1",
    "B1/B2",
    "AVERAGE(B7)",
    "Moving*2",
    "Sum*2",
    "Unknown+1"
  ])("%s has no result", (formula) => {
    expect(evaluateSimpleFormula(formula, cells, names)).toBeUndefined();
  });
});
