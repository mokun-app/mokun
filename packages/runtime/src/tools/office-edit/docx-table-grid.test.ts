import { describe, expect, it } from "vitest";
import { Document, Packer, Paragraph, Table, TableCell, TableRow, WidthType } from "docx";

import { buildDocx } from "../document-writer.js";
import { docxWithTableWidths, fillPlaceholderTableGrids } from "./docx-table-grid.js";
import { OoxmlPackage } from "./ooxml-package.js";

const cell = (text: string, columnSpan?: number) =>
  new TableCell({ children: [new Paragraph(text)], ...(columnSpan ? { columnSpan } : {}) });

/**
 * A table as docx-library versions before 9.16 wrote one they were given no widths for: every
 * grid column the 100-DXA placeholder, the table width as "100%", no cell widths. Current
 * versions derive a real grid, so the fixture rewrites theirs into the shape such files carry.
 */
async function widthlessDocx(rows: string[][], spanRow?: string): Promise<Buffer> {
  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      ...rows.map((row) => new TableRow({ children: row.map((text) => cell(text)) })),
      ...(spanRow ? [new TableRow({ children: [cell(spanRow, rows[0]!.length)] })] : [])
    ]
  });
  const pkg = OoxmlPackage.openBytes(
    await Packer.toBuffer(new Document({ sections: [{ children: [table] }] }))
  );
  pkg.setText(
    "word/document.xml",
    documentXml(pkg.toBuffer())
      .replace(/<w:gridCol w:w="\d+"\/>/g, '<w:gridCol w:w="100"/>')
      .replace('<w:tblW w:type="pct" w:w="5000"/>', '<w:tblW w:type="pct" w:w="100%"/>')
  );
  return pkg.toBuffer();
}

function documentXml(bytes: Buffer): string {
  return OoxmlPackage.openBytes(bytes).text("word/document.xml")!;
}

const gridOf = (xml: string) =>
  [...xml.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map((m) => Number(m[1]));

describe("docxWithTableWidths", () => {
  it("gives a placeholder grid real widths, weighted by the longest text of each column", async () => {
    const bytes = await widthlessDocx([
      ["Tool", "Licence", "Sync"],
      ["Quillnote", "MIT", "Built-in end-to-end sync server with a self-hosted option"],
      ["Ledgerly", "AGPL-3.0", "Git-based"]
    ]);
    expect(gridOf(documentXml(bytes))).toEqual([100, 100, 100]);

    const xml = documentXml(docxWithTableWidths(bytes));
    const grid = gridOf(xml);
    expect(grid).toHaveLength(3);
    expect(grid.every((w) => w > 1000)).toBe(true);
    expect(grid[2]).toBeGreaterThan(grid[0]!);
    // Every cell states its own width too; QuickLook reads either.
    expect([...xml.matchAll(/<w:tcW w:w="(\d+)" w:type="dxa"\/>/g)]).toHaveLength(9);
    expect(xml).toContain("Built-in end-to-end sync server");
  });

  it("fills the whole page content width of a 100 % table", async () => {
    const xml = documentXml(
      docxWithTableWidths(
        await widthlessDocx([
          ["a", "b"],
          ["c", "d"]
        ])
      )
    );
    const pgW = Number(/<w:pgSz\b[^>]*w:w="(\d+)"/.exec(xml)![1]);
    const left = Number(/<w:pgMar\b[^>]*w:left="(\d+)"/.exec(xml)![1]);
    const right = Number(/<w:pgMar\b[^>]*w:right="(\d+)"/.exec(xml)![1]);
    const total = gridOf(xml).reduce((sum, w) => sum + w, 0);
    expect(Math.abs(total - (pgW - left - right))).toBeLessThanOrEqual(2);
  });

  it("gives a spanning cell the sum of the columns it covers", async () => {
    const bytes = await widthlessDocx(
      [
        ["Name", "Note"],
        ["Alpha", "A longer note about the first entry"]
      ],
      "Footer across both"
    );
    const xml = documentXml(docxWithTableWidths(bytes));
    const total = gridOf(xml).reduce((sum, w) => sum + w, 0);
    const lastRow = [...xml.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/g)].at(-1)![0];
    expect(lastRow).toContain(`<w:tcW w:w="${total}" w:type="dxa"/>`);
  });

  it("leaves a file whose tables already carry widths byte-identical", async () => {
    const bytes = await buildDocx({
      blocks: [{ table: { columns: ["Product", "Price"], rows: [["Alpha", "19"]] } }]
    });
    expect(docxWithTableWidths(bytes)).toBe(bytes);
  });

  it("returns bytes that are no zip unchanged", () => {
    const bytes = Buffer.from("not a docx");
    expect(docxWithTableWidths(bytes)).toBe(bytes);
  });
});

describe("fillPlaceholderTableGrids", () => {
  it("keeps cnfStyle first and replaces an existing auto cell width", () => {
    const xml =
      '<w:body><w:tbl><w:tblPr><w:tblW w:w="6000" w:type="dxa"/></w:tblPr>' +
      '<w:tblGrid><w:gridCol w:w="100"/><w:gridCol w:w="100"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr><w:cnfStyle w:val="100000000000"/><w:tcW w:w="0" w:type="auto"/></w:tcPr>' +
      "<w:p><w:r><w:t>ab</w:t></w:r></w:p></w:tc>" +
      "<w:tc><w:p><w:r><w:t>ab</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body>";
    const filled = fillPlaceholderTableGrids(xml)!;
    expect(gridOf(filled)).toEqual([3000, 3000]);
    expect(filled).toContain(
      '<w:tcPr><w:cnfStyle w:val="100000000000"/><w:tcW w:w="3000" w:type="dxa"/></w:tcPr>'
    );
    expect(filled).toContain('<w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p>');
    expect(filled).not.toContain('w:type="auto"');
  });

  it("is null when no table has a placeholder grid", () => {
    expect(
      fillPlaceholderTableGrids(
        '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>'
      )
    ).toBeNull();
  });
});
