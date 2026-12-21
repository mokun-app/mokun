import { existsSync } from "node:fs";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { generateCoworkCorpus, type CoworkCorpus } from "../document/fixtures/cowork-corpus.js";
import { openZip } from "../document/zip-read.js";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";

let corpus: CoworkCorpus;
let dir: string;
beforeAll(async () => {
  dir = await makeTempDir("mokun-edit-document-");
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-edit-corpus-"));
}, 60_000);

async function copyOf(file: string, name: string): Promise<string> {
  const target = path.join(dir, name);
  await copyFile(file, target);
  return target;
}

async function part(file: string, name: string): Promise<Uint8Array | null> {
  return (await openZip(file, (n) => n === name)).bytes(name);
}

async function run(file: string, ops: unknown): Promise<EditDocumentOutcome> {
  const writes: string[] = [];
  const result = await editDocument(file, ops, { beforeWrite: (target) => writes.push(target) });
  if ("error" in result) throw new Error(result.error);
  if (result.written) expect(writes).toEqual([result.outputAbs]);
  return result;
}

/** A letter whose placeholder is split across three differently formatted runs. */
async function letterDocx(): Promise<string> {
  const docx = await import("docx");
  const { Document, Packer, Paragraph, TextRun } = docx;
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({
            children: [
              new TextRun("Sehr geehrte "),
              new TextRun({ text: "{{Kun", bold: true }),
              new TextRun({ text: "de}},", italics: true })
            ]
          }),
          new Paragraph({ children: [new TextRun("Der Rahmenvertrag gilt ab {{Datum}}.")] }),
          new Paragraph({ children: [new TextRun("Leistungen")] })
        ]
      }
    ]
  });
  const file = path.join(dir, `brief-${Date.now()}.docx`);
  await writeFile(file, await Packer.toBuffer(doc));
  return file;
}

describe("edit_document — Word (surgical)", () => {
  it("fills placeholders split across runs and keeps untouched parts byte-identical", async () => {
    const file = await letterDocx();
    const stylesBefore = await part(file, "word/styles.xml");
    const result = await run(file, [
      { op: "fill_placeholders", values: { Kunde: "Muster GmbH", "{{Datum}}": "01.01.2026" } }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.changes[0]).toContain("Kunde (1×)");
    const text = (await extractDocumentArtifact(file)).text;
    expect(text).toContain("Sehr geehrte Muster GmbH,");
    expect(text).toContain("gilt ab 01.01.2026.");
    expect(await part(file, "word/styles.xml")).toEqual(stylesBefore);
  });

  it("never deletes text when the replacement is missing; accepts the usual spellings of it", async () => {
    // Live eval 2026-10-01: {find, new_string} and {find} replaced the match with "" and reported ok.
    const file = await copyOf(corpus.files.docx, "vertrag-missing-replace.docx");
    const missing = await editDocument(
      file,
      [{ op: "replace_text", find: "Laufzeit", replace_all: false }],
      { beforeWrite: () => undefined }
    );
    if ("error" in missing) throw new Error(missing.error);
    expect(missing.written).toBe(false);
    expect(missing.failed[0]?.reason).toContain('replace: ""');
    expect((await extractDocumentArtifact(file)).text).toContain("Laufzeit");

    const aliased = await run(file, [
      { op: "replace_text", find: "31.12.2027", new_string: "31.12.2028" }
    ]);
    expect(aliased.changes).toEqual(['replaced 1× "31.12.2027" → "31.12.2028"']);
    const text = (await extractDocumentArtifact(file)).text;
    expect(text).toContain("Der Vertrag läuft bis 31.12.2028.");
    expect(text).toContain("Laufzeit");

    const deleted = await run(file, [{ op: "replace_text", find: " (Entwurf)", replace: "" }]);
    expect(deleted.failed[0]?.reason ?? "").not.toContain('replace: ""');
  });

  it("rebuilds a finished TOC in place when an edit changes the headings — and only then, never asking Word to update", async () => {
    const { buildDocx } = await import("../document-writer.js");
    const file = path.join(dir, "toc-edit.docx");
    await writeFile(
      file,
      await buildDocx({
        blocks: [
          { toc: { depth: 2, title: "Inhalt" } },
          { heading: "Einleitung", level: 1 },
          { paragraph: "Text der Einleitung." }
        ]
      })
    );
    const documentXml = async () =>
      new TextDecoder().decode((await part(file, "word/document.xml"))!);
    const plain = await run(file, [
      { op: "replace_text", find: "Text der Einleitung.", replace: "Neuer Text." }
    ]);
    expect(plain.note).toBeUndefined();
    expect(await documentXml()).not.toContain('w:dirty="true"');

    const added = await run(file, [
      { op: "append_section", heading: "Fazit", paragraphs: ["Ende."] }
    ]);
    expect(added.note).toContain("Table of contents updated (2 entries;");
    const xml = await documentXml();
    expect(xml).not.toContain('w:dirty="true"');
    expect(new TextDecoder().decode((await part(file, "word/settings.xml"))!)).not.toContain(
      "updateFields"
    );
    const toc = xml.slice(xml.indexOf("<w:sdtContent>"), xml.indexOf("</w:sdtContent>"));
    expect(toc).toMatch(/w:anchor="_Toc0001"[\s\S]*?>Fazit<\/w:t>/);
    expect(xml).toContain('<w:bookmarkStart w:name="_Toc0001"');
  });

  it("refuses an identity replacement instead of reporting a change that changed nothing", async () => {
    // Session e9ca221d: {find: "Einleitung", replace: "Einleitung"} rewrote the file and counted as an edit.
    const file = await copyOf(corpus.files.docx, "vertrag-identity.docx");
    const before = await readFile(file);
    const outcome = await editDocument(
      file,
      [{ op: "replace_text", find: "Laufzeit", replace: "Laufzeit" }],
      { beforeWrite: () => undefined }
    );
    if ("error" in outcome) throw new Error(outcome.error);
    expect(outcome.written).toBe(false);
    expect(outcome.failed[0]?.reason).toContain("identical");
    expect(await readFile(file)).toEqual(before);
  });

  it("tracks a replacement, comments, inserts a table and appends a section", async () => {
    const file = await letterDocx();
    const result = await run(
      file,
      JSON.stringify([
        { op: "replace_text", find: "Rahmenvertrag", replace: "Liefervertrag", track: true },
        { op: "add_comment", on: "Leistungen", text: "Bitte Preise prüfen", author: "Controlling" },
        {
          op: "insert_table_after",
          after: "Leistungen",
          columns: ["Leistung", "Preis"],
          rows: [["Support", "2.400 €"]]
        },
        {
          op: "append_section",
          heading: "Anhang",
          paragraphs: ["Siehe Preisliste."],
          bullets: ["Stand 2026"]
        },
        { op: "replace_text", find: "gibt es nicht", replace: "x" }
      ])
    );
    expect(result.changes).toHaveLength(4);
    expect(result.failed).toEqual([
      { index: 4, op: "replace_text", reason: '"gibt es nicht" not found' }
    ]);
    const xml = new TextDecoder().decode((await part(file, "word/document.xml"))!);
    expect(xml).toMatch(
      /<w:del [^>]*w:author="Mokun"[^>]*><w:r><w:rPr>|<w:del [^>]*w:author="Mokun"[^>]*><w:r><w:delText/
    );
    expect(xml).toContain('<w:delText xml:space="preserve">Rahmenvertrag</w:delText>');
    expect(xml).toContain("Liefervertrag");
    expect(xml).toContain('<w:commentRangeStart w:id="0"/>');
    const comments = new TextDecoder().decode((await part(file, "word/comments.xml"))!);
    expect(comments).toContain("Bitte Preise prüfen");
    const text = (await extractDocumentArtifact(file)).text;
    expect(text).toContain("Support");
    expect(text).toContain("Anhang");
  });
});

describe("edit_document — add_comment arguments", () => {
  it("refuses a comment without the phrase it belongs to instead of commenting the first paragraph", async () => {
    const file = await letterDocx();
    const before = await readFile(file);
    const result = await run(
      file,
      JSON.stringify([
        { op: "add_comment", text: "Leistungen", comment_text: "Bitte Preise prüfen" },
        { op: "add_comment", on: "Leistungen", text: " " }
      ])
    );
    expect(result.changes).toEqual([]);
    expect(result.failed.map((failure) => failure.reason)).toEqual([
      "add_comment needs on (the phrase in the text the comment belongs to)",
      "add_comment needs text (the comment itself)"
    ]);
    expect(await readFile(file)).toEqual(before);
  });
});

describe("edit_document — wrapped table rows", () => {
  it("inserts a totals row sent one array too deep as that row", async () => {
    const file = await letterDocx();
    const result = await run(
      file,
      JSON.stringify([
        {
          op: "insert_table_after",
          after: "Leistungen",
          columns: ["Posten", "Betrag"],
          rows: [["Hotel", "210 Euro"], [["GESAMT", "640 Euro"]]]
        }
      ])
    );
    expect(result.failed).toEqual([]);
    expect(result.changes).toHaveLength(1);
    const text = (await extractDocumentArtifact(file)).text;
    expect(text).toContain("GESAMT");
    expect(text).toContain("640 Euro");
  });
});

describe("edit_document — wrapped text arguments", () => {
  it("reads text a model wrapped ({text: ...}) instead of dropping it", async () => {
    // Live eval 2026-10-05: heading {text: "Nächste Schritte"} and bullets [{text}] were
    // flattened to "" — the section landed without its heading and was reported appended.
    const file = await letterDocx();
    const result = await run(file, [
      {
        op: "append_section",
        heading: { text: "Nächste Schritte" },
        bullets: [{ text: "Review planen" }, "Doku fertigstellen"]
      }
    ]);
    expect(result.failed).toEqual([]);
    const text = (await extractDocumentArtifact(file)).text;
    expect(text).toContain("Nächste Schritte");
    expect(text).toContain("Review planen");
    expect(text).toContain("Doku fertigstellen");
  });

  it("fails the op with a reason when a text field holds more than text", async () => {
    const file = await letterDocx();
    const before = await readFile(file);
    const outcome = await editDocument(
      file,
      [{ op: "append_section", heading: { text: "Fazit", level: 2 }, paragraphs: ["Ende."] }],
      { beforeWrite: () => undefined }
    );
    if ("error" in outcome) throw new Error(outcome.error);
    expect(outcome.written).toBe(false);
    expect(outcome.failed[0]?.op).toBe("append_section");
    expect(outcome.failed[0]?.reason).toContain("expected plain text");
    expect(await readFile(file)).toEqual(before);
  });
});

/** A paper whose notes were typed as "[n]" into the text — what create_document wrote in the live eval. */
async function typedNotesDocx(): Promise<string> {
  const { Document, Packer, Paragraph, TextRun } = await import("docx");
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ children: [new TextRun("Das Album erschien 2022.[1]")] }),
          new Paragraph({ children: [new TextRun("Pitchfork sprach von Americana.[2]")] }),
          new Paragraph({ children: [new TextRun("[1] Wikipedia.")] })
        ]
      }
    ]
  });
  const file = path.join(dir, `typed-notes-${Date.now()}.docx`);
  await writeFile(file, await Packer.toBuffer(doc));
  return file;
}

describe("edit_document — what an op does not use, and typed note markers", () => {
  it("reports an op key it never read instead of dropping it silently", async () => {
    // Live eval 2026-10-05: {op:"append_section", heading, footnote} lost every note and said ok.
    const file = await letterDocx();
    const result = await run(file, [
      {
        op: "append_section",
        heading: "Fußnoten (Fortsetzung)",
        footnote: "Riant, Southern Gothic Fiction, 2024."
      },
      { op: "replace_text", find: "Leistungen", replace: "Leistungsumfang", comment: "" }
    ]);
    expect(result.changes).toHaveLength(2);
    expect(result.ignored).toEqual([
      { index: 0, keys: ["footnote"], reason: "append_section does not use footnote" }
    ]);
    expect(result.note).toContain(
      '{op:"add_footnote", after:"<phrase in the text>", text:"<note>"}'
    );
    expect(result.note).toContain("append_section paragraphs take {text, footnote}");
  });

  it("does not report keys of a failed op or the alias it read", async () => {
    const file = await letterDocx();
    const outcome = await editDocument(
      file,
      [
        {
          op: "replace_text",
          old_string: "{{Datum}}",
          new_string: "01.01.2026",
          replace_all: false
        },
        { op: "replace_text", find: "gibt es nicht", replace: "x", style: "bold" }
      ],
      { beforeWrite: () => undefined }
    );
    if ("error" in outcome) throw new Error(outcome.error);
    expect(outcome.changes).toHaveLength(1);
    expect(outcome.ignored).toBeUndefined();
  });

  it("treats an op repeating the call's path as read, and another path as unused", async () => {
    // Traces 2026-10-03..06: 43 of 43 ops[].path repeated the call's path.
    const file = await letterDocx();
    const outcome = await editDocument(
      file,
      [
        { op: "replace_text", path: "brief.docx", find: "Leistungen", replace: "Leistungsumfang" },
        {
          op: "replace_text",
          path: "anderer.docx",
          find: "Rahmenvertrag",
          replace: "Liefervertrag"
        }
      ],
      { beforeWrite: () => undefined, requestedPath: "brief.docx" }
    );
    if ("error" in outcome) throw new Error(outcome.error);
    expect(outcome.changes).toHaveLength(2);
    expect(outcome.ignored).toEqual([
      { index: 1, keys: ["path"], reason: "replace_text does not use path" }
    ]);
  });

  it("notes typed markers the edit wrote while the file has no Word footnote — report-only", async () => {
    // Live eval 2026-10-06: "[1]" → "[^1]" via replace_text, reported ok, file still without footnotes.
    const file = await typedNotesDocx();
    const result = await run(file, [
      { op: "replace_text", find: "2022.[1]", replace: "2022.[^1]" },
      { op: "replace_text", find: "Americana.[2]", replace: "Americana.[^2]" }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.written).toBe(true);
    expect(result.note).toContain(
      'Typed note markers: 2 like "[^1]" in 2 paragraph(s) without a Word footnote; the document has no Word footnotes.'
    );
    expect(result.note).toContain("1 paragraph(s) start with a marker");
    expect(result.note).toContain('{op:"set_footnote", note:<n>, text} rewrites note [^n]');
    expect(result.note).not.toContain("cannot");
  });

  it('notes a typed "[^n]: …" notes list even without a marker in running text', async () => {
    // Live eval 2026-10-06: 13 calls appended 27 "[^54]: Zur …" paragraphs under
    // "Ergänzende Fußnoten (54–67)"; no note fired and validate_artifact passed.
    const { buildDocx } = await import("../document-writer.js");
    const file = path.join(dir, "caret-notes.docx");
    await writeFile(
      file,
      await buildDocx({
        blocks: [{ paragraph: "Das Album erschien 2022.", footnote: "Album-Credits." }]
      })
    );
    const result = await run(file, [
      {
        op: "append_section",
        heading: "Ergänzende Fußnoten (54–67)",
        paragraphs: [
          { text: "[^54]: Zur dreigliedrigen Struktur vgl. Buckley, S. 23." },
          { text: "[^55]: Vgl. Frith, S. 215." }
        ]
      }
    ]);
    expect(result.note).toContain(
      "Typed notes list: 2 paragraph(s) start with \"[^n]\" — the read view's notation for a Word footnote, typed as plain text; the document's 1 Word footnote(s) sit elsewhere."
    );
    expect(result.note).toContain('{op:"add_footnote"');
  });

  it("stays quiet when the edit writes no marker — or writes one only into a real note", async () => {
    const file = await typedNotesDocx();
    const result = await run(file, [{ op: "replace_text", find: "[2]", replace: "" }]);
    expect(result.changes).toHaveLength(1);
    expect(result.note).toBeUndefined();
    const noted = await run(file, [
      { op: "add_footnote", after: "Americana.", text: "Vgl. [3], S. 4." }
    ]);
    expect(noted.failed).toEqual([]);
    expect(noted.note).toBeUndefined();
  });
});

describe("edit_document — PowerPoint (surgical)", () => {
  it("edits text, a table and notes, duplicates a slide, and keeps the chart part intact", async () => {
    const file = await copyOf(corpus.files.pptx, "deck.pptx");
    const chartBefore = await part(file, "ppt/charts/chart1.xml");
    const result = await run(file, [
      { op: "replace_text", find: "Budgetplanung", replace: "Budget" },
      {
        op: "set_table",
        slide: 2,
        rows: [
          ["Lizenzen", "14.000", "15.400"],
          ["Hardware", "7.000", "6.500"]
        ]
      },
      { op: "set_notes", slide: 1, text: "Neue Notiz" },
      { op: "duplicate_slide", slide: 1 },
      { op: "duplicate_slide", slide: 4 }
    ]);
    expect(result.changes).toHaveLength(4);
    expect(result.failed[0]).toMatchObject({ index: 4, reason: expect.stringContaining("chart") });
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.units).toHaveLength(4);
    expect(artifact.text).toContain("Budget 2026");
    expect(artifact.text).toContain("14.000");
    expect(artifact.text).toContain("Neue Notiz");
    expect(await part(file, "ppt/charts/chart1.xml")).toEqual(chartBefore);
  });
});

describe("edit_document — PowerPoint slide deletion", () => {
  it("deletes slides by their current numbers and leaves no dangling part or reference", async () => {
    const file = await copyOf(corpus.files.pptx, "delete-deck.pptx");
    const before = await extractDocumentArtifact(file);
    const slideCount = before.units.length;
    expect(slideCount).toBeGreaterThanOrEqual(3);
    const text = (name: string) =>
      part(file, name).then((b) => (b ? Buffer.from(b).toString() : ""));
    const presentationBefore = await text("ppt/presentation.xml");
    const relsBefore = await text("ppt/_rels/presentation.xml.rels");
    const result = await run(file, [{ op: "delete_slide", slides: [2] }]);
    expect(result.failed).toEqual([]);
    expect(result.changes[0]).toContain(`now has ${slideCount - 1}`);
    const after = await extractDocumentArtifact(file);
    expect(after.units).toHaveLength(slideCount - 1);
    const presentation = await text("ppt/presentation.xml");
    const rels = await text("ppt/_rels/presentation.xml.rels");
    const types = await text("[Content_Types].xml");
    expect([...presentation.matchAll(/<p:sldId\b/g)]).toHaveLength(slideCount - 1);
    // Every remaining slide-list entry resolves; every override names a present part.
    for (const [, rId] of presentation.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)) {
      expect(rels).toContain(`Id="${rId}"`);
    }
    // (The fixture's own overrides are not this op's business — only slides and notes.)
    for (const [, partName] of types.matchAll(
      /<Override\b[^>]*PartName="\/(ppt\/(?:slides|notesSlides)\/[^"]+)"/g
    )) {
      expect(await part(file, partName!), partName).not.toBeNull();
    }
    for (const [, id] of presentation.matchAll(/<p14:sldId\b[^>]*id="(\d+)"/g)) {
      expect(presentation).toMatch(new RegExp(`<p:sldId\\b[^>]*id="${id}"`));
    }
    expect(presentation).not.toBe(presentationBefore);
    expect(rels).not.toBe(relsBefore);
  });

  it("names each deleted slide the way the read view does, so a wrong number shows", async () => {
    const { handlePresentationTool } =
      await import("../definitions/handlers/presentation-tool-handlers.js");
    const root = await makeTempDir("mokun-delete-named-");
    const created = JSON.parse(
      (await handlePresentationTool(
        "create_presentation",
        {
          title: "Strategie 2027",
          path: "presentations/strategie.pptx",
          slides: [
            { layout: "title", title: "Strategie 2027" },
            { layout: "bullets", title: "Markt", bullets: [{ text: "Wachstum 8 %" }] },
            { layout: "bullets", title: "Anhang", bullets: [{ text: "Quellen" }] }
          ]
        },
        { workspaceRoot: root }
      ))!
    ) as { path: string };
    const result = await run(path.join(root, created.path), [{ op: "delete_slide", slides: [2] }]);
    expect(result.changes[0]).toBe(
      'deleted slide 2 "Markt"; the deck now has 2 (later slides moved up)'
    );
  });

  it("reads a PDF-style delete_pages on a deck as slide deletion and keeps one slide", async () => {
    const file = await copyOf(corpus.files.pptx, "delete-pages-deck.pptx");
    const slideCount = (await extractDocumentArtifact(file)).units.length;
    const pages = await run(file, [{ op: "delete_pages", pages: [1] }]);
    expect(pages.failed).toEqual([]);
    const all = await run(file, [
      { op: "delete_slide", slides: Array.from({ length: slideCount - 1 }, (_, i) => i + 1) }
    ]);
    expect(all.failed[0]).toMatchObject({ reason: expect.stringContaining("at least one slide") });
  });
});

describe("edit_document — Excel", () => {
  it("sets values and formulas surgically with cached results and appends rows", async () => {
    const file = await copyOf(corpus.files.xlsx, "lizenzen.xlsx");
    const result = await run(file, [
      { op: "set", ref: "Kosten!C5", value: "14000" },
      { op: "set", cells: [{ ref: "D9", formula: "=SUM(B4:B5)" }], sheet: "Kosten" },
      { op: "append_rows", sheet: "Plan 2026", rows: [["2027-01", 1200]] }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.changes[0]).toMatch(/Kosten!C5 \(Lizenzkosten\): "13,?800(\.00 €)?" → 14000/);
    expect(result.changes[1]).toContain("(= 20500)");
    const artifact = await extractDocumentArtifact(file);
    expect(artifact.text).toMatch(/14,?000/);
    expect(artifact.text).toContain("2027-01");
    expect(new TextDecoder().decode((await part(file, "xl/workbook.xml"))!)).toContain(
      'fullCalcOnLoad="1"'
    );
  });

  it("reports entries that are not ops at their call position instead of dropping them", async () => {
    const file = await copyOf(corpus.files.xlsx, "lizenzen-unreadable-entry.xlsx");
    const result = await run(file, [
      { op: "set", ref: "Kosten!C5", value: "14000" },
      "not json at all",
      null,
      { op: "set", ref: "Kosten!C6", value: "15000" }
    ]);
    expect(result.written).toBe(true);
    expect(result.changes).toHaveLength(2);
    expect(result.failed.map((f) => f.index)).toEqual([1, 2]);
    expect(result.failed[0]?.reason).toContain("op 2 is not an op object");
  });

  it("keeps the call position of a failing op behind an unreadable entry", async () => {
    const file = await copyOf(corpus.files.xlsx, "lizenzen-shifted-index.xlsx");
    const result = await run(file, [
      42,
      { op: "set", ref: "Kosten!C5", amount: 1 },
      { op: "set", ref: "Kosten!C6", value: "15000" }
    ]);
    expect(result.failed.map((f) => f.index)).toEqual([0, 1]);
  });

  it("refuses a call above the op cap instead of applying a prefix of it", async () => {
    const file = await copyOf(corpus.files.xlsx, "lizenzen-over-cap.xlsx");
    const before = await readFile(file);
    const ops = Array.from({ length: 101 }, () => ({ op: "set", ref: "Kosten!C5", value: "1" }));
    const outcome = await editDocument(file, ops, { beforeWrite: () => undefined });
    expect(outcome).toHaveProperty("error");
    expect((outcome as { error: string }).error).toContain("at most 100 ops");
    expect(Buffer.compare(before, await readFile(file))).toBe(0);
  });

  it("queues two edits of one file and leaves no temp file behind", async () => {
    const file = await copyOf(corpus.files.xlsx, "lizenzen-queued.xlsx");
    const [a, b] = await Promise.all([
      run(file, [{ op: "set", ref: "Kosten!C5", value: "111" }]),
      run(file, [{ op: "set", ref: "Kosten!C6", value: "222" }])
    ]);
    expect([a.failed, b.failed]).toEqual([[], []]);
    const text = (await extractDocumentArtifact(file)).text;
    expect(text).toMatch(/111/);
    expect(text).toMatch(/222/);
    const { readdir } = await import("node:fs/promises");
    expect((await readdir(dir)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it("refuses a cell edit without a value instead of clearing the cell", async () => {
    const file = await copyOf(corpus.files.xlsx, "lizenzen-missing-value.xlsx");
    const outcome = await editDocument(file, [{ op: "set", ref: "Kosten!C5", amount: 14000 }], {
      beforeWrite: () => undefined
    });
    if ("error" in outcome) throw new Error(outcome.error);
    expect(outcome.written).toBe(false);
    expect(outcome.failed[0]?.reason).toContain("set needs value or formula for C5");
    expect((await extractDocumentArtifact(file)).text).toMatch(/13,?800/);
    const aliased = await run(file, [{ op: "set", ref: "Kosten!C5", new_value: 14000 }]);
    expect(aliased.failed).toEqual([]);
  });

  it("applies cell edits around a row insert in the order sent", async () => {
    const file = await copyOf(corpus.files.xlsx, "order.xlsx");
    const result = await run(file, [
      { op: "insert_rows", sheet: "Kosten", at: 2, rows: [["Neu", 1, 2]] },
      { op: "set", ref: "Kosten!B5", value: 99 },
      { op: "append_rows", sheet: "Kosten", rows: [["Z", 1]] }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.changes).toHaveLength(3);
    const ordered = await run(await copyOf(corpus.files.xlsx, "order2.xlsx"), [
      { op: "set", ref: "Kosten!B5", value: 99 },
      { op: "number_format", sheet: "Kosten", range: "B5", numFmt: "0.00" },
      { op: "set", ref: "Kosten!B6", value: 98 },
      { op: "insert_rows", sheet: "Kosten", at: 2, rows: [["Neu", 1, 2]] }
    ]);
    expect(ordered.failed).toEqual([]);
  });

  it("writes structural edits of a workbook with pictures to an (edited) copy", async () => {
    const plain = await copyOf(corpus.files.xlsx, "plain.xlsx");
    const inPlace = await run(plain, [
      { op: "add_sheet", name: "Notizen", columns: ["Text"], rows: [["ok"]] },
      { op: "insert_rows", sheet: "Kosten", at: 4, rows: [["Neu", 1, 2]] }
    ]);
    expect(inPlace.outputAbs).toBe(plain);
    expect((await extractDocumentArtifact(plain)).units.map((u) => u.title)).toContain("Notizen");

    // A workbook with a drawing (picture) must not be round-tripped in place.
    const pictured = await copyOf(corpus.files.xlsx, "pictured.xlsx");
    const ExcelJS = ((await import("@excel.js/exceljs")) as { default?: unknown }).default as {
      Workbook: new () => {
        xlsx: { readFile(f: string): Promise<void>; writeFile(f: string): Promise<void> };
        addImage(i: unknown): number;
        worksheets: Array<{ addImage(id: number, r: unknown): void }>;
      };
    };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(pictured);
    const png = Buffer.from(
      "89504e470d0a1a0a0000000d4948445200000001000000010806000000" +
        "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082",
      "hex"
    );
    wb.worksheets[0]!.addImage(wb.addImage({ buffer: png, extension: "png" }), {
      tl: { col: 6, row: 1 },
      ext: { width: 10, height: 10 }
    });
    await wb.xlsx.writeFile(pictured);
    const before = await readFile(pictured);
    const copy = await run(pictured, [{ op: "rename_sheet", sheet: "Kosten", name: "Ausgaben" }]);
    expect(copy.outputAbs).toBe(path.join(dir, "pictured (edited).xlsx"));
    expect(copy.note).toContain("pictures/drawings");
    expect(await readFile(pictured)).toEqual(before);
    expect(existsSync(copy.outputAbs)).toBe(true);
  });
});

describe("Office templates (Phase 8)", () => {
  it("reads theme fonts and colors", async () => {
    const { parseThemeXml } = await import("./template-theme.js");
    const theme = parseThemeXml(
      '<a:theme><a:themeElements><a:clrScheme name="x"><a:dk1><a:sysClr val="windowText" lastClr="111111"/></a:dk1><a:lt1><a:srgbClr val="FAFAFA"/></a:lt1><a:accent1><a:srgbClr val="7a1f2b"/></a:accent1><a:accent2><a:srgbClr val="C9A227"/></a:accent2></a:clrScheme><a:fontScheme name="y"><a:majorFont><a:latin typeface="Georgia"/></a:majorFont><a:minorFont><a:latin typeface="Source Sans 3"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>'
    );
    expect(theme).toEqual({
      headingFont: "Georgia",
      bodyFont: "Source Sans 3",
      accent: "7A1F2B",
      accentSecondary: "C9A227",
      text: "111111",
      background: "FAFAFA"
    });
  });

  it("creates a Word document with the template's styles", async () => {
    const docx = await import("docx");
    const templateFile = path.join(dir, "vorlage.docx");
    await writeFile(
      templateFile,
      await docx.Packer.toBuffer(
        new docx.Document({
          styles: {
            paragraphStyles: [
              {
                id: "Heading1",
                name: "Heading 1",
                basedOn: "Normal",
                run: { font: "Georgia", color: "7A1F2B", size: 40 }
              }
            ]
          },
          sections: [{ children: [new docx.Paragraph("Vorlage")] }]
        })
      )
    );
    const { handleDocumentTool } =
      await import("../definitions/handlers/document-tool-handlers.js");
    const result = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        dir,
        {
          title: "Bericht",
          path: "artifacts/bericht/bericht.docx",
          template: "vorlage.docx",
          blocks: [
            { type: "heading", text: "Kosten", level: 1 },
            { type: "paragraph", text: "Text" }
          ]
        },
        {}
      ))!
    ) as { success: boolean; path: string };
    expect(result.success).toBe(true);
    const styles = new TextDecoder().decode(
      (await part(path.join(dir, result.path), "word/styles.xml"))!
    );
    expect(styles).toContain("Georgia");
    expect(styles).toContain("7A1F2B");
    const missing = JSON.parse(
      (await handleDocumentTool(
        "create_document",
        dir,
        { title: "X", template: "fehlt.dotx", blocks: [{ type: "paragraph", text: "a" }] },
        {}
      ))!
    ) as { success: boolean; error: string };
    expect(missing).toMatchObject({
      success: false,
      error: expect.stringContaining("template not found")
    });
  });
});

describe("edit_document — write and verification guarantees", () => {
  it("keeps the workbook's bytes when every structural op failed", async () => {
    const file = await copyOf(corpus.files.xlsx, "all-library-failed.xlsx");
    const before = await readFile(file);
    const result = await run(file, [{ op: "rename_sheet", sheet: "Gibt es nicht", name: "X" }]);
    expect(result.written).toBe(false);
    expect(result.failed).toHaveLength(1);
    expect(await readFile(file)).toEqual(before);
  });
});
