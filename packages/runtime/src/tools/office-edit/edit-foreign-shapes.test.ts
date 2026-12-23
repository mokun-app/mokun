import { Document, Packer, Paragraph, Table, TableCell, TableRow } from "docx";
import { describe, expect, it } from "vitest";

import { docxInsertTableAfter } from "./docx-ops.js";
import { OoxmlPackage } from "./ooxml-package.js";
import { pptxSlides } from "./pptx-ops.js";
import { applyXlsxLibraryOp, loadWorkbook } from "./xlsx-library-ops.js";

describe("insert_table_after inside a table cell", () => {
  it("leaves the cell ending with a paragraph", async () => {
    const table = new Table({
      rows: [
        new TableRow({ children: [new TableCell({ children: [new Paragraph("Anchor cell")] })] })
      ]
    });
    const pkg = OoxmlPackage.openBytes(
      await Packer.toBuffer(new Document({ sections: [{ children: [table] }] }))
    );
    const outcome = docxInsertTableAfter(pkg, { after: "Anchor", columns: ["A"], rows: [["1"]] });
    expect(outcome.ok).toBe(true);
    const xml = pkg.text("word/document.xml")!;
    expect(xml).not.toMatch(/<\/w:tbl>\s*<\/w:tc>/);
    expect(xml).toContain("</w:tbl><w:p/></w:tc>");
  });
});

describe("pptx relationships", () => {
  it("reads any attribute order and a target given from the package root", () => {
    const pkg = OoxmlPackage.openBytes(new Uint8Array(emptyZip()));
    pkg.setText(
      "ppt/presentation.xml",
      '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst></p:presentation>'
    );
    pkg.setText(
      "ppt/_rels/presentation.xml.rels",
      '<Relationships><Relationship Type="urn:slide" Target="/ppt/slides/slide1.xml" Id="rId2" />' +
        '<Relationship Type="urn:slide" Target="slides/slide2.xml" Id="rId3" /></Relationships>'
    );
    expect(pptxSlides(pkg).map((slide) => slide.part)).toEqual([
      "ppt/slides/slide1.xml",
      "ppt/slides/slide2.xml"
    ]);
  });
});

/** A zip with no entries. */
function emptyZip(): Buffer {
  return Buffer.from([0x50, 0x4b, 0x05, 0x06, ...new Array<number>(18).fill(0)]);
}

describe("style ops over a very large range", () => {
  it("says which part of the range it left untouched", async () => {
    const mod = (await import("@excel.js/exceljs")) as typeof import("@excel.js/exceljs") & {
      default?: typeof import("@excel.js/exceljs");
    };
    const source = new (mod.default ?? mod).Workbook();
    source.addWorksheet("Data").addRow([1]);
    const workbook = await loadWorkbook(Buffer.from(await source.xlsx.writeBuffer()));
    const outcome = applyXlsxLibraryOp(workbook, {
      op: "number_format",
      range: "A1:B15000",
      numFmt: "0.00"
    });
    expect(outcome).toMatchObject({ ok: true });
    expect(outcome.ok && outcome.summary).toContain("only the first 20000 of 30000 cells");
  });
});
