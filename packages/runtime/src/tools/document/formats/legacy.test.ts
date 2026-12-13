import { writeFile } from "node:fs/promises";
import path from "node:path";

import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { readEpubChapters, tryOfficeParserText } from "./legacy.js";

function minimalEpub(): Uint8Array {
  const chapter = (title: string, body: string) =>
    `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body><h1>${title}</h1><p>${body}</p></body></html>`;
  return zipSync({
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    ),
    "OEBPS/content.opf": strToU8(
      '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Handbuch</dc:title><dc:identifier id="id">x</dc:identifier></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'
    ),
    "OEBPS/c1.xhtml": strToU8(chapter("Einleitung", "Lizenzkosten steigen 2026.")),
    "OEBPS/c2.xhtml": strToU8(chapter("Budget", "Hardware sinkt auf 6.900 Euro."))
  });
}

describe("readEpubChapters", () => {
  it("returns the full text of every spine chapter", async () => {
    const file = path.join(await makeTempDir("mokun-epub-"), "handbuch.epub");
    await writeFile(file, minimalEpub());
    const chapters = await readEpubChapters(file);
    expect(chapters).toHaveLength(2);
    expect(chapters[0]!.text).toContain("Lizenzkosten steigen 2026.");
    expect(chapters[1]!.text).toContain("Hardware sinkt auf 6.900 Euro.");
  });
});

function minimalDocx(paragraphs: string[]): Uint8Array {
  const body = paragraphs.map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`).join("");
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    ),
    "word/document.xml": strToU8(
      `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`
    )
  });
}

describe("tryOfficeParserText", () => {
  it("extracts the paragraphs of a Word file", async () => {
    const file = path.join(await makeTempDir("mokun-docx-"), "bericht.docx");
    await writeFile(file, minimalDocx(["Lizenzkosten steigen 2026.", "Hardware sinkt."]));
    const text = await tryOfficeParserText(file);
    expect(text).toContain("Lizenzkosten steigen 2026.");
    expect(text).toContain("Hardware sinkt.");
  });

  it("returns null for a file it cannot parse", async () => {
    const file = path.join(await makeTempDir("mokun-docx-"), "kaputt.docx");
    await writeFile(file, "not a zip");
    expect(await tryOfficeParserText(file)).toBeNull();
  });
});
