import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { editDocument } from "./edit-document.js";
import { xlsxRoundTripRisks } from "./xlsx-library-ops.js";

async function baseWorkbook(): Promise<Record<string, Uint8Array>> {
  const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
    default?: typeof import("@excel.js/exceljs");
  };
  const book = new (mod.default ?? mod).Workbook();
  const sheet = book.addWorksheet("Data");
  sheet.addRow(["a", 1]);
  sheet.getCell("A1").note = "an invented remark";
  return unzipSync(new Uint8Array(await book.xlsx.writeBuffer()));
}

/** A part ExcelJS does not know, declared in the content types. */
function addPart(parts: Record<string, Uint8Array>, name: string, type: string): void {
  parts[name] = strToU8("<x/>");
  parts["[Content_Types].xml"] = strToU8(
    strFromU8(parts["[Content_Types].xml"]!).replace(
      "</Types>",
      `<Override PartName="/${name}" ContentType="${type}"/></Types>`
    )
  );
}

function editPart(
  parts: Record<string, Uint8Array>,
  name: string,
  change: (xml: string) => string
): void {
  parts[name] = strToU8(change(strFromU8(parts[name]!)));
}

const OFFICE_RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** A workbook as Excel ordinarily saves it after a page setup. */
async function savedByExcel(): Promise<Record<string, Uint8Array>> {
  const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
    default?: typeof import("@excel.js/exceljs");
  };
  const book = new (mod.default ?? mod).Workbook();
  const sheet = book.addWorksheet("Data", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.addRow(["item", "amount"]);
  sheet.addRow(["paper", 12.5]);
  sheet.addRow(["sum", { formula: "SUM(B2:B2)", result: 12.5 }]);
  sheet.getColumn(1).width = 24;
  sheet.getCell("B2").numFmt = "#,##0.00";
  book.definedNames.add("Data!$B$2", "amounts");
  const parts = unzipSync(new Uint8Array(await book.xlsx.writeBuffer()));

  addPart(
    parts,
    "xl/calcChain.xml",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"
  );
  addPart(
    parts,
    "xl/printerSettings/printerSettings1.bin",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings"
  );
  parts["xl/worksheets/_rels/sheet1.xml.rels"] = strToU8(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${OFFICE_RELS}/printerSettings" Target="../printerSettings/printerSettings1.bin"/></Relationships>`
  );
  editPart(parts, "xl/worksheets/sheet1.xml", (xml) =>
    xml
      .replace(/<page(?:Setup|Margins)\b[^>]*\/>/g, "")
      .replace(/<sheetPr\b[^>]*?(?:\/>|>[\s\S]*?<\/sheetPr>)/, "")
      .replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
      .replace(
        "</worksheet>",
        `<pageMargins left="0.25" right="0.3" top="0.9" bottom="0.8" header="0.1" footer="0.2"/><pageSetup paperSize="8" scale="70" fitToWidth="2" orientation="landscape" r:id="rId1"/></worksheet>`
      )
      .replace(
        "<worksheet ",
        xml.includes("xmlns:r=") ? "<worksheet " : `<worksheet xmlns:r="${OFFICE_RELS}" `
      )
  );
  return parts;
}

async function insertRow(parts: Record<string, Uint8Array>) {
  const file = path.join(await makeTempDir("mokun-xlsx-parts-"), "book.xlsx");
  const original = Buffer.from(zipSync(parts));
  await writeFile(file, original);
  const result = await editDocument(file, [{ op: "insert_rows", at: 1, count: 1 }], {
    beforeWrite: () => undefined
  });
  if ("error" in result) throw new Error(result.error);
  return { file, original, result };
}

describe("edit_document — what a workbook round trip would lose", () => {
  it("edits a workbook in place as Excel ordinarily saves it, keeping the page setup", async () => {
    const parts = await savedByExcel();
    expect(Object.keys(parts)).toEqual(
      expect.arrayContaining([
        "xl/styles.xml",
        "xl/theme/theme1.xml",
        "xl/sharedStrings.xml",
        "xl/calcChain.xml",
        "docProps/core.xml",
        "docProps/app.xml",
        "xl/printerSettings/printerSettings1.bin"
      ])
    );
    expect(await xlsxRoundTripRisks(Buffer.from(zipSync(parts)))).toEqual([]);
    const { file, result } = await insertRow(parts);
    expect(result.outputAbs).toBe(file);
    expect(result.note).toBeUndefined();
    const written = unzipSync(await readFile(file));
    const sheet = strFromU8(written["xl/worksheets/sheet1.xml"]!);
    for (const value of [
      'left="0.25"',
      'bottom="0.8"',
      'paperSize="8"',
      'scale="70"',
      'fitToWidth="2"',
      'fitToPage="1"',
      'orientation="landscape"',
      'state="frozen"',
      'width="24"'
    ])
      expect(sheet).toContain(value);
    expect(strFromU8(written["xl/workbook.xml"]!)).toContain("amounts");
  });

  it("edits a workbook in place when the round trip keeps every part", async () => {
    const { file, result } = await insertRow(await baseWorkbook());
    expect(result.outputAbs).toBe(file);
    expect(result.note).toBeUndefined();
  });

  for (const [label, name, type] of [
    ["threaded comments", "xl/threadedComments/threadedComment1.xml", "application/x-threaded"],
    ["slicers", "xl/slicers/slicer1.xml", "application/x-slicer"],
    ["connections", "xl/connections.xml", "application/x-connections"],
    ["customXml", "customXml/item1.xml", "application/x-custom"]
  ] as const) {
    it(`writes a copy when ${label} would be lost`, async () => {
      const parts = await baseWorkbook();
      addPart(parts, name, type);
      const { file, original, result } = await insertRow(parts);
      expect(result.outputAbs).not.toBe(file);
      expect(result.note).toContain(label === "threaded comments" ? "threadedComments" : label);
      expect(Buffer.compare(original, await readFile(file))).toBe(0);
    });
  }

  it("writes a copy when a sheet extension block would be lost", async () => {
    const parts = await baseWorkbook();
    const sheet = "xl/worksheets/sheet1.xml";
    parts[sheet] = strToU8(
      strFromU8(parts[sheet]!).replace(
        "</worksheet>",
        '<extLst><ext uri="{05C60535-1F16-4fd2-B633-F4F36F0B64E0}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:sparklineGroups/></ext></extLst></worksheet>'
      )
    );
    const { file, original, result } = await insertRow(parts);
    expect(result.outputAbs).not.toBe(file);
    expect(result.note).toContain("sheet extensions");
    expect(Buffer.compare(original, await readFile(file))).toBe(0);
  });
});
