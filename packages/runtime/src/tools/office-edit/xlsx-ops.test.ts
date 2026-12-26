import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { columnIndex } from "../../utils/document-ref.js";
import { OoxmlPackage } from "./ooxml-package.js";
import { xlsxAppendRows, xlsxSetCells, xlsxSheets } from "./xlsx-ops.js";

const SHEET_PART = "xl/worksheets/sheet1.xml";

async function packageWithSheet(
  sheetXml: string,
  extraParts: Record<string, string> = {}
): Promise<OoxmlPackage> {
  const extra = Object.fromEntries(
    Object.entries(extraParts).map(([name, text]) => [name, strToU8(text)])
  );
  const bytes = zipSync({
    ...extra,
    "xl/workbook.xml": strToU8(
      '<workbook xmlns:r="r"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>'
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
    ),
    [SHEET_PART]: strToU8(sheetXml)
  });
  return OoxmlPackage.open(bytes);
}

/** The per-edit whole-sheet algorithm the batch editor replaced. */
function referenceSetCell(xml: string, ref: string, cell: (style: string) => string): string {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
  const col = columnIndex(m[1]!);
  const row = Number(m[2]);
  const rowMatch = new RegExp(`<row\\b[^>]*\\br="${row}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`).exec(xml);
  const cellRe = new RegExp(`<c\\b[^>]*\\br="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`);
  const existing = rowMatch ? cellRe.exec(rowMatch[0]) : null;
  const style = existing ? (/\bs="(\d+)"/.exec(existing[0])?.[1] ?? "") : "";
  const newCell = cell(style);
  if (!rowMatch) {
    const rows = [...xml.matchAll(/<row\b[^>]*\br="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g)];
    const after = rows.filter((r) => Number(r[1]) < row).pop();
    const newRow = `<row r="${row}">${newCell}</row>`;
    if (after) {
      const at = after.index + after[0].length;
      return xml.slice(0, at) + newRow + xml.slice(at);
    }
    return /<sheetData\/>/.test(xml)
      ? xml.replace("<sheetData/>", () => `<sheetData>${newRow}</sheetData>`)
      : xml.replace(/<sheetData>/, () => `<sheetData>${newRow}`);
  }
  let rowXml = rowMatch[0].endsWith("/>") ? rowMatch[0].replace(/\/>$/, "></row>") : rowMatch[0];
  const inRow = cellRe.exec(rowXml);
  if (inRow) {
    rowXml = rowXml.slice(0, inRow.index) + newCell + rowXml.slice(inRow.index + inRow[0].length);
  } else {
    const cells = [...rowXml.matchAll(/<c\b[^>]*\br="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)];
    const next = cells.find((c) => columnIndex(c[1]!) > col);
    const at = next ? next.index : rowXml.lastIndexOf("</row>");
    rowXml = rowXml.slice(0, at) + newCell + rowXml.slice(at);
  }
  return xml.slice(0, rowMatch.index) + rowXml + xml.slice(rowMatch.index + rowMatch[0].length);
}

const SHEETS: Record<string, string> = {
  pretty: [
    '<worksheet><dimension ref="A1:C4"/><sheetData>',
    '  <row r="1" spans="1:3"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="C1" s="2"><v>3</v></c></row>',
    '  <row r="2"/>',
    '  <row r="4"><c r="B4" s="5"><v>7</v></c></row>',
    "</sheetData></worksheet>"
  ].join("\n"),
  compact:
    '<worksheet><sheetData><row r="3"><c r="A3"><v>1</v></c></row><row r="7"><c r="A7"><v>2</v></c></row></sheetData></worksheet>',
  empty: "<worksheet><sheetData/></worksheet>"
};

const EDITS = ["B1", "A2", "C2", "D3", "B4", "A1", "A9", "A5", "B5", "A0", "C7", "B3", "A2"];

describe("xlsxSetCells batch editing", () => {
  for (const [name, sheetXml] of Object.entries(SHEETS)) {
    it(`matches the per-cell whole-sheet rewrite on a ${name} sheet`, async () => {
      const edits = EDITS.filter((ref) => !ref.endsWith("0")).map((ref, i) => ({
        ref,
        value: i % 3 === 0 ? `text ${i}` : i
      }));

      const pkg = await packageWithSheet(sheetXml);
      const outcome = xlsxSetCells(pkg, "Data", edits);
      expect(outcome.ok).toBe(true);

      let expected = sheetXml;
      for (const edit of edits) {
        expected = referenceSetCell(expected, edit.ref, (style) => {
          const s = style ? ` s="${style}"` : "";
          return typeof edit.value === "number"
            ? `<c r="${edit.ref}"${s}><v>${edit.value}</v></c>`
            : `<c r="${edit.ref}"${s} t="inlineStr"><is><t xml:space="preserve">${edit.value}</t></is></c>`;
        });
      }
      expect(pkg.text(SHEET_PART)).toBe(expected);
    });
  }

  it("lets later formulas read cells written earlier in the same batch", async () => {
    const pkg = await packageWithSheet(SHEETS.compact!);
    const outcome = xlsxSetCells(pkg, "Data", [
      { ref: "A1", value: 40 },
      { ref: "A2", value: 2 },
      { ref: "A4", formula: "=A1+A2" }
    ]);
    expect(outcome).toMatchObject({ ok: true });
    expect(pkg.text(SHEET_PART)).toContain(`<c r="A4"><f>A1+A2</f><v>42</v></c>`);
  });
});

describe("xlsx-ops edge cases", () => {
  it("reads rows without an r attribute as consecutive row numbers", async () => {
    const pkg = await packageWithSheet(
      '<worksheet><sheetData><row><c r="A1"><v>1</v></c></row><row><c r="A2"><v>2</v></c></row></sheetData></worksheet>'
    );
    expect(xlsxSetCells(pkg, "Data", [{ ref: "B2", value: 9 }])).toMatchObject({ ok: true });
    const xml = pkg.text(SHEET_PART)!;
    expect(xml).not.toContain('<row r="2">');
    expect(xml).toContain('<c r="B2"><v>9</v></c>');
    const appended = xlsxAppendRows(pkg, "Data", [["x"]]);
    expect(appended).toMatchObject({ ok: true });
    expect(pkg.text(SHEET_PART)).toContain('<row r="3">');
  });

  it("rejects numbers Excel cannot store and cells outside the grid", async () => {
    const pkg = await packageWithSheet(SHEETS.compact!);
    expect(xlsxSetCells(pkg, "Data", [{ ref: "A1", value: Number.NaN }])).toMatchObject({
      ok: false
    });
    expect(xlsxSetCells(pkg, "Data", [{ ref: "A1", value: Infinity }])).toMatchObject({
      ok: false
    });
    expect(xlsxSetCells(pkg, "Data", [{ ref: "XFE1", value: 1 }])).toMatchObject({ ok: false });
    expect(xlsxSetCells(pkg, "Data", [{ ref: "A1048577", value: 1 }])).toMatchObject({
      ok: false
    });
    expect(xlsxSetCells(pkg, "Data", [{ ref: "XFD1048576", value: 1 }])).toMatchObject({
      ok: true
    });
    expect(xlsxAppendRows(pkg, "Data", [[Number.NaN]])).toMatchObject({ ok: false });
    expect(xlsxAppendRows(pkg, "Data", [["late"]])).toMatchObject({ ok: false });
  });

  it("drops the calculation chain when a formula cell becomes a value", async () => {
    const pkg = await packageWithSheet(
      '<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>A1*2</f><v>2</v></c></row></sheetData></worksheet>',
      {
        "xl/calcChain.xml": '<calcChain><c r="B1" i="1"/></calcChain>',
        "[Content_Types].xml":
          '<Types><Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/><Override PartName="/xl/workbook.xml" ContentType="x"/></Types>'
      }
    );
    const rels = pkg.relsPath("xl/workbook.xml");
    pkg.setText(
      rels,
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="calcChain" Target="calcChain.xml"/></Relationships>'
    );
    expect(xlsxSetCells(pkg, "Data", [{ ref: "A1", value: 5 }])).toMatchObject({ ok: true });
    expect(pkg.has("xl/calcChain.xml")).toBe(true);
    expect(xlsxSetCells(pkg, "Data", [{ ref: "B1", value: 7 }])).toMatchObject({ ok: true });
    expect(pkg.has("xl/calcChain.xml")).toBe(false);
    expect(pkg.text(rels)).not.toContain("calcChain");
    expect(pkg.text("[Content_Types].xml")).not.toContain("calcChain");
    expect(pkg.text("[Content_Types].xml")).toContain("workbook.xml");
  });

  it("refuses to overwrite the anchor of a shared formula until its cells are rewritten", async () => {
    const pkg = await packageWithSheet(
      '<worksheet><sheetData><row r="1"><c r="A1"><f t="shared" ref="A1:A2" si="0">B1*2</f><v>2</v></c></row><row r="2"><c r="A2"><f t="shared" si="0"/><v>4</v></c></row></sheetData></worksheet>'
    );
    const refused = xlsxSetCells(pkg, "Data", [{ ref: "A1", value: 1 }]);
    expect(refused).toMatchObject({ ok: false, reason: expect.stringContaining("A1:A2") });
    expect(
      xlsxSetCells(pkg, "Data", [
        { ref: "A2", value: 3 },
        { ref: "A1", value: 1 }
      ])
    ).toMatchObject({ ok: true });
  });

  it("refuses to overwrite the anchor of a multi-cell array formula", async () => {
    const pkg = await packageWithSheet(
      '<worksheet><sheetData><row r="1"><c r="A1"><f t="array" ref="A1:A2">B1:B2*2</f><v>2</v></c></row><row r="2"><c r="A2"><v>4</v></c></row></sheetData></worksheet>'
    );
    expect(xlsxSetCells(pkg, "Data", [{ ref: "A1", value: 1 }])).toMatchObject({ ok: false });
    expect(xlsxSetCells(pkg, "Data", [{ ref: "A2", value: 1 }])).toMatchObject({ ok: true });
  });

  it("lists sheets whatever the attribute order", async () => {
    const pkg = await packageWithSheet("<worksheet><sheetData/></worksheet>");
    pkg.setText(
      "xl/workbook.xml",
      '<workbook xmlns:r="r"><sheets><sheet r:id="rId1" sheetId="1" name="Data &amp; More"/></sheets></workbook>'
    );
    pkg.setText(
      pkg.relsPath("xl/workbook.xml"),
      '<Relationships><Relationship Target="worksheets/sheet1.xml" Type="t" Id="rId1"/></Relationships>'
    );
    expect(xlsxSheets(pkg)).toEqual([{ name: "Data & More", part: SHEET_PART }]);
  });
});
