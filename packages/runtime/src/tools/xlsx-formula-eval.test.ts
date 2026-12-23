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
