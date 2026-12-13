import { writeFile } from "node:fs/promises";
import path from "node:path";

import { strToU8, zipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { openZip } from "../document/zip-read.js";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";

let dir: string;
beforeAll(async () => {
  dir = await makeTempDir("mokun-docx-table-ops-");
});

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const HEADER_FILL = '<w:shd w:val="clear" w:color="auto" w:fill="1F3864"/>';
const BODY_TCPR = (w: number) =>
  `<w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:tcBorders><w:bottom w:val="single" w:sz="8" w:color="AA0000"/></w:tcBorders></w:tcPr>`;

const cell = (text: string, header: boolean, w: number) =>
  header
    ? `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${HEADER_FILL}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr><w:t>${text}</w:t></w:r></w:p></w:tc>`
    : `<w:tc>${BODY_TCPR(w)}<w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:i/></w:rPr><w:t>${text}</w:t></w:r></w:p></w:tc>`;
const row = (cells: string[], header = false) =>
  `<w:tr>${header ? "<w:trPr><w:tblHeader/></w:trPr>" : "<w:trPr><w:cantSplit/></w:trPr>"}${cells.map((c) => cell(c, header, 3000)).join("")}</w:tr>`;
const table = (rows: string[][]) =>
  `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>${rows.map((r, i) => row(r, i === 0)).join("")}</w:tbl>`;
const para = (text: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const item = (text: string) =>
  `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;

const FOOTER = `<w:ftr ${W}><w:p><w:r><w:t>Muster GmbH - vertraulich</w:t></w:r></w:p></w:ftr>`;
const SECT = `<w:sectPr><w:footerReference w:type="default" r:id="rId9" xmlns:r="${REL}"/></w:sectPr>`;
const BODY =
  para("Quartalsbericht Nordwind", "Title") +
  para("Umsatz", "Heading2") +
  para("Die Tabelle zeigt den Umsatz je Region.") +
  table([
    ["Region", "Umsatz", "Anteil"],
    ["Nord", "120", "40"],
    ["Sued", "180", "60"]
  ]) +
  para("Aufgaben", "Heading2") +
  item("Zahlen pruefen") +
  item("Bericht versenden");

async function fixture(name: string, body = BODY): Promise<string> {
  const heading = `<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>`;
  const parts = {
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`
    ),
    "word/_rels/document.xml.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="${REL}/footer" Target="footer1.xml"/></Relationships>`
    ),
    "word/styles.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>${heading}</w:styles>`
    ),
    "word/footer1.xml": strToU8(FOOTER),
    "word/document.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}${SECT}</w:body></w:document>`
    )
  };
  const file = path.join(dir, name);
  await writeFile(file, zipSync(parts));
  return file;
}

async function run(file: string, ops: unknown): Promise<EditDocumentOutcome> {
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  return result;
}

const part = async (file: string, name: string) =>
  (await openZip(file, (n) => n === name)).text(name) ?? "";

const rowsOf = (xml: string) => [...xml.matchAll(/<w:tr>[\s\S]*?<\/w:tr>/g)].map((m) => m[0]);
const textsOf = (rowXml: string) =>
  [...rowXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]);

describe("edit_document - Word table ops on an existing table", () => {
  it("append_rows adds a body-formatted row and leaves list, header and footer alone", async () => {
    const file = await fixture("append.docx");
    const footerBefore = await part(file, "word/footer1.xml");
    const result = await run(file, [{ op: "append_rows", rows: [["West", "90", "30"]] }]);
    expect(result.failed).toEqual([]);
    expect(result.changes[0]).toContain("added 1 row(s) as row 4");
    const xml = await part(file, "word/document.xml");
    const rows = rowsOf(xml);
    expect(rows).toHaveLength(4);
    expect(textsOf(rows[3]!)).toEqual(["West", "90", "30"]);
    expect(rows[0]).toContain(HEADER_FILL);
    expect(rows[3]).not.toContain("w:shd");
    expect(rows[3]).not.toContain("tblHeader");
    expect(rows[3]).toContain(BODY_TCPR(3000));
    expect(rows[3]).toContain('<w:jc w:val="right"/>');
    expect(rows[3]).toContain("<w:i/>");
    expect(rows[3]).toContain("<w:cantSplit/>");
    expect(xml.match(/<w:numPr>/g)).toHaveLength(2);
    expect(xml).toContain("Zahlen pruefen");
    expect(await part(file, "word/footer1.xml")).toBe(footerBefore);
    expect((await extractDocumentArtifact(file)).text).toContain("West");
  });

  it("insert_rows puts rows between body rows, copying the row above", async () => {
    const file = await fixture("insert.docx");
    const result = await run(file, [
      {
        op: "insert_rows",
        table: 1,
        at: 3,
        rows: [
          ["Mitte", "1", "2"],
          ["Ost", "3", "4"]
        ]
      }
    ]);
    expect(result.failed).toEqual([]);
    const rows = rowsOf(await part(file, "word/document.xml"));
    expect(rows.map((r) => textsOf(r)[0])).toEqual(["Region", "Nord", "Mitte", "Ost", "Sued"]);
    expect(rows[2]).not.toContain("w:shd");
  });

  it("insert_rows before the header row is refused", async () => {
    const file = await fixture("insert-header.docx");
    const result = await run(file, [{ op: "insert_rows", at: 1, rows: [["x", "y", "z"]] }]);
    expect(result.changes).toEqual([]);
    expect(result.failed[0]!.reason).toContain("header");
  });

  it("set changes one cell and keeps its formatting", async () => {
    const file = await fixture("set.docx");
    const result = await run(file, [
      { op: "set", after: "Umsatz je Region", row: 2, col: 2, value: "125" }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.changes[0]).toContain('"120" → "125"');
    const rows = rowsOf(await part(file, "word/document.xml"));
    expect(textsOf(rows[1]!)).toEqual(["Nord", "125", "40"]);
    expect(rows[1]).toContain("<w:i/>");
    expect(rows[0]).toContain(HEADER_FILL);
  });

  it("names the available tables when the address is wrong", async () => {
    const file = await fixture("two.docx", BODY + para("Anhang") + table([["A", "B", "C"]]));
    const missing = await run(file, [{ op: "append_rows", rows: [["1", "2", "3"]] }]);
    expect(missing.failed[0]!.reason).toContain("table 1 after");
    expect(missing.failed[0]!.reason).toContain("[Region | Umsatz | Anteil]");
    const wrong = await run(file, [{ op: "append_rows", table: 5, rows: [["1", "2", "3"]] }]);
    expect(wrong.failed[0]!.reason).toContain("no table 5");
  });

  it("never turns append_rows into append_section, and refuses extra values", async () => {
    const file = await fixture("wide.docx");
    const before = await part(file, "word/document.xml");
    const result = await run(file, [{ op: "append_rows", rows: [["a", "b", "c", "d"]] }]);
    expect(result.changes).toEqual([]);
    expect(result.failed[0]!.reason).toContain("4 values");
    expect(await part(file, "word/document.xml")).toBe(before);
  });
});
