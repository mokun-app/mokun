import { describe, expect, it } from "vitest";

import type { XlsxSpec } from "./document-writer-types.js";
import { buildXlsx } from "./document-writer-xlsx.js";
import { OoxmlPackage } from "./office-edit/ooxml-package.js";

async function build(rows: XlsxSpec["sheets"][number]["rows"]) {
  const pkg = await OoxmlPackage.open(
    await buildXlsx({ sheets: [{ name: "Plan", columns: ["A", "B", "C"], rows }] })
  );
  const sheet = pkg.text("xl/worksheets/sheet1.xml")!;
  return {
    cell: (ref: string) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`).exec(sheet)?.[0] ?? "",
    workbook: pkg.text("xl/workbook.xml")!
  };
}

const formula = (text: string) => ({ formula: text });

describe("buildXlsx cached formula results", () => {
  it("leaves a sum uncached when a cell in its range cannot be computed", async () => {
    const { cell, workbook } = await build([
      [1, formula('IF(A2>0,5,"")'), null],
      [2, 3, formula("SUM(B2:B3)")],
      [formula("C3*2"), formula("Other!A1"), formula("SUM(B2:B3)+1")]
    ]);
    for (const ref of ["B2", "C3", "A4", "B4", "C4"]) expect(cell(ref)).not.toContain("<v>");
    expect(workbook).toContain('fullCalcOnLoad="1"');
  });

  it("writes an empty cell as blank and counts it as zero", async () => {
    const { cell, workbook } = await build([
      [4, null, formula("A2+B2")],
      [5, "", formula("A3*B3+D3")]
    ]);
    expect(cell("B2")).not.toContain("<v>");
    expect(cell("B3")).not.toContain("<v>");
    expect(cell("C2")).toContain("<v>4</v>");
    expect(cell("C3")).toContain("<v>0</v>");
    expect(workbook).not.toContain("fullCalcOnLoad");
  });

  it("skips text in a range and leaves a direct reference to text uncached", async () => {
    const { cell } = await build([
      ["open", 2, formula("SUM(A2:B2)")],
      [{ value: 7, link: "https://example.com" }, 1, formula("A3+B3")]
    ]);
    expect(cell("C2")).toContain("<v>2</v>");
    expect(cell("C3")).not.toContain("<v>");
  });
});
