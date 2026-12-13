import { copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { generateCoworkCorpus, type CoworkCorpus } from "../document/fixtures/cowork-corpus.js";
import { openZip } from "../document/zip-read.js";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";

let dir: string;
let corpus: CoworkCorpus;
beforeAll(async () => {
  dir = await makeTempDir("mokun-section-ops-");
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-section-corpus-"));
}, 60_000);

async function manual(headings: Array<[string, 1 | 2 | 3]> = []): Promise<string> {
  const { Document, Packer, Paragraph, Table, TableRow, TableCell, HeadingLevel } =
    await import("docx");
  const levels = {
    1: HeadingLevel.HEADING_1,
    2: HeadingLevel.HEADING_2,
    3: HeadingLevel.HEADING_3
  };
  const plan: Array<[string, 1 | 2 | 3]> =
    headings.length > 0
      ? headings
      : [
          ["Einleitung", 1],
          ["Betrieb", 1],
          ["Monitoring", 2],
          ["Anhang", 1]
        ];
  const children = plan.flatMap(([text, level]) => [
    new Paragraph({ text, heading: levels[level] }),
    new Paragraph({ text: `Inhalt von ${text}` }),
    ...(text === "Betrieb"
      ? [
          new Table({
            rows: [
              new TableRow({ children: [new TableCell({ children: [new Paragraph("Zelle")] })] })
            ]
          })
        ]
      : [])
  ]);
  const file = path.join(dir, `handbuch-${Math.random().toString(36).slice(2)}.docx`);
  await writeFile(file, await Packer.toBuffer(new Document({ sections: [{ children }] })));
  return file;
}

async function run(file: string, ops: unknown): Promise<EditDocumentOutcome> {
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  return result;
}

async function documentXml(file: string): Promise<string> {
  const bytes = (await openZip(file, (n) => n === "word/document.xml")).bytes("word/document.xml");
  return Buffer.from((await bytes) ?? new Uint8Array()).toString("utf8");
}

describe("edit_document — delete_section (Word)", () => {
  it("removes a middle section with its table and nested headings, keeps the next one", async () => {
    const file = await manual();
    const result = await run(file, [{ op: "delete_section", heading: "Betrieb" }]);
    expect(result.failed).toEqual([]);
    expect(result.changes[0]).toContain('deleted section "Betrieb"');
    expect(result.changes[0]).toContain("1 table(s)");
    const xml = await documentXml(file);
    expect(xml).not.toContain("Betrieb");
    expect(xml).not.toContain("Monitoring");
    expect(xml).not.toContain("<w:tbl>");
    expect(xml).toContain("Inhalt von Einleitung");
    expect(xml).toContain("Anhang");
    expect(xml).toContain("Inhalt von Anhang");
    expect((await extractDocumentArtifact(file)).extractionOutcome).not.toBe("unavailable");
  });

  it("removes the last section and keeps the body's final sectPr", async () => {
    const file = await manual();
    const result = await run(file, [{ op: "delete_section", heading: "anhang" }]);
    expect(result.changes[0]).toContain('"Anhang"');
    const xml = await documentXml(file);
    expect(xml).not.toContain("Anhang");
    expect(xml).toContain("Inhalt von Betrieb");
    expect(xml.trimEnd().endsWith("</w:sectPr></w:body></w:document>")).toBe(true);
  });

  it("stops at a heading of the same level only, so a level-2 delete leaves its parent", async () => {
    const file = await manual();
    await run(file, [{ op: "delete_section", heading: "Monitoring", level: 2 }]);
    const xml = await documentXml(file);
    expect(xml).not.toContain("Monitoring");
    expect(xml).toContain("Inhalt von Betrieb");
    expect(xml).toContain("Anhang");
  });

  it("fails with the existing headings when the heading is not found, leaving the file alone", async () => {
    const file = await manual();
    const before = await readFile(file);
    const result = await run(file, [{ op: "delete_section", heading: "Glossar" }]);
    expect(result.written).toBe(false);
    expect(result.failed[0]?.reason).toContain('"Einleitung" (H1)');
    expect(result.failed[0]?.reason).toContain('"Monitoring" (H2)');
    expect(await readFile(file)).toEqual(before);
  });

  it("refuses an ambiguous heading, lists the candidates, and resolves with occurrence", async () => {
    const file = await manual([
      ["Notizen", 1],
      ["Zahlen", 1],
      ["Notizen", 2]
    ]);
    const refused = await run(file, [{ op: "delete_section", heading: "Notizen" }]);
    expect(refused.written).toBe(false);
    expect(refused.failed[0]?.reason).toContain("ambiguous");
    expect(refused.failed[0]?.reason).toContain("#1 H1, #2 H2");
    await run(file, [{ op: "delete_section", heading: "Notizen", level: 2 }]);
    const xml = await documentXml(file);
    expect(xml.match(/Notizen/g)?.length).toBe(2);
  });

  it("keeps a section break that lived inside the removed range", async () => {
    const file = await manual();
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await readFile(file));
    const xml = await zip.file("word/document.xml")!.async("string");
    const broken = xml.replace(
      "Inhalt von Monitoring</w:t></w:r></w:p>",
      'Inhalt von Monitoring</w:t></w:r></w:p><w:p><w:pPr><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:pPr></w:p>'
    );
    expect(broken).not.toBe(xml);
    zip.file("word/document.xml", broken);
    await writeFile(file, await zip.generateAsync({ type: "nodebuffer" }));
    await run(file, [{ op: "delete_section", heading: "Betrieb" }]);
    const after = await documentXml(file);
    expect(after).not.toContain("Betrieb");
    expect(after).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
  });

  it("points a markdown heading in replace_text at the real headings and delete_section", async () => {
    const file = await manual();
    const result = await run(file, [
      { op: "replace_text", find: "# Anhang\nInhalt von Anhang", replace: "" }
    ]);
    expect(result.failed[0]?.reason).toContain("Headings:");
    expect(result.failed[0]?.reason).toContain("delete_section");
  });

  it("says what a deleted section held by kind: paragraphs, list items, tables, images", async () => {
    const file = await manual();
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(await readFile(file));
    const xml = await zip.file("word/document.xml")!.async("string");
    const extra =
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>Punkt A</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="3"/></w:numPr></w:pPr><w:r><w:t>Punkt B</w:t></w:r></w:p>' +
      "<w:p><w:r><w:drawing><wp:inline/></w:drawing></w:r></w:p>";
    const patched = xml.replace(
      "Inhalt von Betrieb</w:t></w:r></w:p>",
      `Inhalt von Betrieb</w:t></w:r></w:p>${extra}`
    );
    expect(patched).not.toBe(xml);
    zip.file("word/document.xml", patched);
    await writeFile(file, await zip.generateAsync({ type: "nodebuffer" }));
    const result = await run(file, [{ op: "delete_section", heading: "Betrieb" }]);
    expect(result.changes[0]).toContain(
      "heading + 3 paragraph(s), 1 sub-heading(s), 2 list item(s), 1 table(s), 1 image(s)"
    );
  });

  it("deletes a heading section from the corpus Word file", async () => {
    const target = path.join(dir, "corpus-copy.docx");
    await copyFile(corpus.files.docx, target);
    const result = await run(target, [{ op: "delete_section", heading: "Leistungen" }]);
    expect(result.failed).toEqual([]);
    expect(await documentXml(target)).not.toContain("Leistungen");
  });
});

describe("append_section after a heading", () => {
  it("lands behind the whole section, before the next same-level heading, styled like it", async () => {
    const file = await manual([
      ["§1 Gegenstand", 2],
      ["§2 Lieferung", 2],
      ["Hinweis", 3],
      ["§3 Laufzeit", 2]
    ]);
    const result = await run(file, [
      {
        op: "append_section",
        after: "§2 Lieferung",
        heading: "§3 Vertraulichkeit",
        paragraphs: ["Beide Seiten behandeln Preise vertraulich."]
      }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.changes[0]).toContain('after the section "§2 Lieferung"');
    const xml = await documentXml(file);
    const order = ["Inhalt von Hinweis", "§3 Vertraulichkeit", "Beide Seiten", "§3 Laufzeit"].map(
      (text) => xml.indexOf(text)
    );
    expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!))).toBe(true);
    const inserted =
      /<w:p>(<w:pPr>[\s\S]*?<\/w:pPr>)<w:r>(?:<w:rPr>[\s\S]*?<\/w:rPr>)?<w:t xml:space="preserve">§3 Vertraulichkeit/.exec(
        xml
      );
    expect(inserted?.[1]).toContain('w:val="Heading2"');
  });

  it("names the headings when the anchor is not one of them", async () => {
    const file = await manual();
    const result = await run(file, [
      { op: "append_section", after: "Kapitel 9", paragraphs: ["Text"] }
    ]);
    expect(result.failed[0]!.reason).toContain('"Betrieb" (H1)');
  });
});
