import { describe, expect, it } from "vitest";

import { jsonPieces } from "./json-pieces.js";

const joined = (value: unknown) => [...jsonPieces(value)].join("");

describe("jsonPieces", () => {
  it("joins to exactly what JSON.stringify returns", () => {
    const rows = Array.from({ length: 1_300 }, (_, i) => ({
      row: i,
      cells: [`Posten ${i}`, 'ä€😀\n"quoted"', null],
      raw: [i / 3, undefined, Number.NaN]
    }));
    const values: unknown[] = [
      {
        key: "k",
        artifact: { units: [{ text: "x".repeat(2_000), tables: [{ rows }] }, { text: "y" }] }
      },
      [1, undefined, () => 1, Symbol("s"), { a: undefined, b: [undefined], c: () => 1 }],
      {
        a: 1,
        nested: { deep: { deeper: { deepest: { z: { y: { x: { w: [1, 2, { v: 1 }] } } } } } } }
      },
      Array.from({ length: 1_025 }, (_, i) => (i % 7 === 0 ? undefined : i)),
      { empty: [], none: {}, date: new Date(Date.UTC(2025, 2, 31)), map: new Map([[1, 2]]) },
      "plain string",
      {
        long: `${'ä\n"'.repeat(200_000)}😀`,
        pairAtCut: `${"a".repeat(262_143)}😀${"b".repeat(300_000)}`
      },
      ["x".repeat(262_145), "y"],
      42,
      null,
      Object.assign(Object.create(null) as object, { a: 1 })
    ];
    for (const value of values) expect(joined(value)).toBe(JSON.stringify(value));
  });

  it("yields nothing for a value JSON.stringify drops", () => {
    expect([...jsonPieces(undefined)]).toEqual([]);
    expect([...jsonPieces(() => 1)]).toEqual([]);
  });

  it("keeps each piece small however long the arrays are", () => {
    const rows = Array.from({ length: 20_000 }, (_, i) => ({ row: i, cells: ["a", "b", "c"] }));
    const pieces = [...jsonPieces({ table: { rows } })];
    const whole = JSON.stringify({ table: { rows } }).length;
    expect(Math.max(...pieces.map((piece) => piece.length))).toBeLessThan(whole / 20);
    expect(pieces.length).toBeGreaterThan(20);
  });
});
