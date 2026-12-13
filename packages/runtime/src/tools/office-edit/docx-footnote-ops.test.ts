import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { strToU8, zipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { openZip } from "../document/zip-read.js";
import { footnoteId } from "./docx-footnote-ops.js";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";

let dir: string;
beforeAll(async () => {
  dir = await makeTempDir("mokun-docx-footnotes-");
});

async function run(file: string, ops: unknown): Promise<EditDocumentOutcome> {
  const result = await editDocument(file, ops, { beforeWrite: () => undefined });
  if ("error" in result) throw new Error(result.error);
  return result;
}

async function partText(file: string, name: string): Promise<string> {
  return (await openZip(file, (n) => n === name)).text(name) ?? "";
}

const readView = async (file: string) => (await extractDocumentArtifact(file)).text;

/** A paper as create_document writes it: one real footnote, formatted notes. */
async function createdPaper(name: string): Promise<string> {
  const { buildDocx } = await import("../document-writer.js");
  const file = path.join(dir, name);
  await writeFile(
    file,
    await buildDocx({
      blocks: [
        { heading: "Einleitung", level: 1 },
        { paragraph: "Das Album erschien 2022 bei AWAL.", footnote: "Album-Credits, 2022." },
        { paragraph: "Riant liest es als Southern Gothic. Pitchfork sprach von Americana." }
      ]
    })
  );
  return file;
}

/** A Word file Mokun did not write: no footnotes part, no styles part, no document relationships. */
async function foreignDocx(name: string, styles?: string): Promise<string> {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const parts: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
    ),
    "_rels/.rels": strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
    ),
    "word/document.xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>` +
        '<w:p><w:r w:rsidR="00A1"><w:rPr><w:b/></w:rPr><w:t>Die Figur stirbt am Ende des Albums.</w:t><w:tab/></w:r></w:p>' +
        "<w:p><w:r><w:t>Zweiter Absatz.</w:t></w:r></w:p>" +
        "<w:sectPr/></w:body></w:document>"
    )
  };
  if (styles) {
    parts["word/styles.xml"] = strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}>${styles}</w:styles>`
    );
    parts["word/_rels/document.xml.rels"] = strToU8(
      '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
    );
    parts["[Content_Types].xml"] = strToU8(
      new TextDecoder()
        .decode(parts["[Content_Types].xml"])
        .replace(
          "</Types>",
          '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'
        )
    );
  }
  const file = path.join(dir, name);
  await writeFile(file, zipSync(parts));
  return file;
}

describe("add_footnote", () => {
  it("puts a real footnote right after the phrase on a create_document file, formatted like its neighbours", async () => {
    const file = await createdPaper("add.docx");
    const result = await run(file, [
      {
        op: "add_footnote",
        after: "Southern Gothic.",
        text: "Riant, Southern Gothic Fiction, 2024."
      }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.changes).toEqual([
      'footnote [^2] added after "Southern Gothic.": "Riant, Southern Gothic Fiction, 2024."'
    ]);
    const text = await readView(file);
    expect(text).toContain(
      "Riant liest es als Southern Gothic.[^2] Pitchfork sprach von Americana."
    );
    expect(text).toContain("[^2]: Riant, Southern Gothic Fiction, 2024.");
    const notes = await partText(file, "word/footnotes.xml");
    const [first, added] = [
      ...notes.matchAll(/<w:footnote w:id="([12])">([\s\S]*?)<\/w:footnote>/g)
    ].map((m) => m[2]!);
    // Same number run and text formatting as the note create_document wrote.
    expect(added!.replace(/<w:t[^>]*>[^<]*<\/w:t>/g, "")).toBe(
      first!.replace(/<w:t[^>]*>[^<]*<\/w:t>/g, "")
    );
    expect(await partText(file, "word/document.xml")).toContain(
      '<w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="2"/>'
    );
  });

  it("creates the footnotes part, its relationship, content type and styles in a foreign file", async () => {
    const file = await foreignDocx("foreign.docx");
    const result = await run(file, [
      { op: "add_footnote", anchor: "stirbt", note: "Vgl. Track 18." }
    ]);
    expect(result).toMatchObject({ written: true, failed: [] });
    const text = await readView(file);
    expect(text).toContain("Die Figur stirbt[^1] am Ende des Albums.");
    expect(text).toContain("[^1]: Vgl. Track 18.");

    const footnotes = await partText(file, "word/footnotes.xml");
    expect(footnotes).toContain('<w:footnote w:type="separator" w:id="-1">');
    expect(footnotes).toContain('<w:footnote w:type="continuationSeparator" w:id="0">');
    expect(footnotes).toContain('<w:pStyle w:val="FootnoteText"/>');
    const rels = await partText(file, "word/_rels/document.xml.rels");
    expect(rels).toMatch(/Type="[^"]*\/relationships\/footnotes" Target="footnotes.xml"/);
    expect(rels).toMatch(/Type="[^"]*\/relationships\/styles" Target="styles.xml"/);
    const types = await partText(file, "[Content_Types].xml");
    expect(types).toContain(
      'PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"'
    );
    expect(types).toContain(
      'PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"'
    );
    const styles = await partText(file, "word/styles.xml");
    expect(styles).toContain('w:styleId="FootnoteReference"');
    expect(styles).toContain('<w:vertAlign w:val="superscript"/>');
    expect(styles).toContain('w:styleId="FootnoteText"');

    // The split run keeps its attributes and formatting on both halves, and its tab.
    const body = await partText(file, "word/document.xml");
    expect(body).toContain(
      '<w:r w:rsidR="00A1"><w:rPr><w:b/></w:rPr><w:t>Die Figur stirbt</w:t></w:r>' +
        '<w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="1"/></w:r>' +
        '<w:r w:rsidR="00A1"><w:rPr><w:b/></w:rPr><w:t xml:space="preserve"> am Ende des Albums.</w:t><w:tab/></w:r>'
    );

    // A second note numbers on and reuses the parts it found.
    await run(file, [{ op: "add_footnote", after: "Zweiter Absatz.", text: "Zweite Notiz." }]);
    expect(await readView(file)).toContain("[^2]: Zweite Notiz.");
    expect(
      (await partText(file, "word/_rels/document.xml.rels")).match(/relationships\/footnotes"/g)
    ).toHaveLength(1);
  });

  it("uses the file's own footnote styles, found by their built-in name (a German Word file)", async () => {
    const file = await foreignDocx(
      "deutsch.docx",
      '<w:style w:type="paragraph" w:default="1" w:styleId="Standard"><w:name w:val="Normal"/></w:style>' +
        '<w:style w:type="character" w:styleId="Funotenzeichen"><w:name w:val="footnote reference"/><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style>' +
        '<w:style w:type="paragraph" w:styleId="Funotentext"><w:name w:val="footnote text"/></w:style>'
    );
    await run(file, [{ op: "add_footnote", after: "Albums.", text: "Quelle." }]);
    expect(await partText(file, "word/document.xml")).toContain(
      '<w:rStyle w:val="Funotenzeichen"/></w:rPr><w:footnoteReference w:id="1"/>'
    );
    expect(await partText(file, "word/footnotes.xml")).toContain('<w:pStyle w:val="Funotentext"/>');
    const styles = await partText(file, "word/styles.xml");
    expect(styles).not.toContain("FootnoteReference");
    expect(styles).not.toContain("FootnoteText");
  });

  it("drops the read view's typed label from the note text and says so", async () => {
    const file = await createdPaper("label.docx");
    const result = await run(file, [
      { op: "add_footnote", after: "Americana.", text: "[^54]: Zur Gattung vgl. Frith, 1996." }
    ]);
    expect(result.changes[0]).toContain('dropped the typed label "[^54]:"');
    expect(await readView(file)).toContain("[^2]: Zur Gattung vgl. Frith, 1996.");
  });

  it("fails with an actionable reason and leaves the file untouched when the phrase is not there", async () => {
    const file = await createdPaper("missing.docx");
    const before = await readFile(file);
    const result = await run(file, [
      { op: "add_footnote", after: "gibt es nicht", text: "x" },
      { op: "add_footnote", after: "bei AWAL.[^1]", text: "x" },
      { op: "add_footnote", after: "AWAL" }
    ]);
    expect(result.written).toBe(false);
    expect(result.failed.map((f) => f.reason)).toEqual([
      'no paragraph contains "gibt es nicht" — send a phrase exactly as it stands in one paragraph',
      'no paragraph contains "bei AWAL.[^1]" — "[^1]" is how the read view shows a footnote reference, not text in the file; send the words before it',
      "add_footnote needs text (the note itself)"
    ]);
    expect(await readFile(file)).toEqual(before);
  });

  // Live eval G-t2 2026-10-06: a call repeated after a partial failure doubled notes behind one phrase.
  it("adds the same note behind the same phrase only once", async () => {
    const file = await createdPaper("repeat.docx");
    const op = { op: "add_footnote", after: "Southern Gothic.", text: "Vgl. ebd." };
    expect((await run(file, [op])).failed).toEqual([]);
    const again = await run(file, [op]);
    expect(again.written).toBe(false);
    expect(again.failed.map((f) => f.reason)).toEqual([
      'footnote [^2] with this text already follows "Southern Gothic." — nothing added (set_footnote {note:2, text} changes it)'
    ]);
    expect((await run(file, [{ ...op, text: "Riant, 2024." }])).failed).toEqual([]);
  });

  it("explains a replace_text find that copies the read view's footnote mark", async () => {
    const file = await createdPaper("find-mark.docx");
    const result = await run(file, [
      { op: "replace_text", find: "bei AWAL.[^1]", replace: "bei AWAL." }
    ]);
    expect(result.failed.map((f) => f.reason)).toEqual([
      '"bei AWAL.[^1]" not found — "[^1]" is how the read view shows a real Word footnote, not text in the file: find the words around it (the footnote stays; set_footnote {note:1, text} changes the note)'
    ]);
  });
});

describe("set_footnote / remove_footnote", () => {
  it("rewrites a note by the number the read view shows, in any spelling", async () => {
    const file = await createdPaper("set.docx");
    const result = await run(file, [
      { op: "set_footnote", note: "[^1]", text: "Album-Credits, Daughters of Cain / AWAL, 2022." }
    ]);
    expect(result.changes).toEqual([
      'footnote [^1]: "Album-Credits, 2022." → "Album-Credits, Daughters of Cain / AWAL, 2022."'
    ]);
    expect(await readView(file)).toContain("[^1]: Album-Credits, Daughters of Cain / AWAL, 2022.");
    expect(await partText(file, "word/footnotes.xml")).toMatch(
      /<w:footnote w:id="1"><w:p>(?:<w:pPr>[\s\S]*?<\/w:pPr>)?<w:r><w:rPr><w:rStyle w:val="FootnoteReference"\/><\/w:rPr><w:footnoteRef\/><\/w:r>/
    );

    const unknown = await run(file, [
      { op: "set_footnote", id: 9, text: "x" },
      { op: "set_footnote", note: 1 }
    ]);
    expect(unknown.failed.map((f) => f.reason)).toEqual([
      "no footnote [^9] — the file has footnotes 1",
      "set_footnote needs text (the new note text); to delete the note use remove_footnote"
    ]);
  });

  it("removes a note and its reference, keeping the text around it", async () => {
    const file = await createdPaper("remove.docx");
    await run(file, [{ op: "add_footnote", after: "Southern Gothic.", text: "Zweite." }]);
    const result = await run(file, [{ op: "remove_footnote", note: 1 }]);
    expect(result.changes).toEqual(['footnote [^1] removed: "Album-Credits, 2022."']);
    const text = await readView(file);
    expect(text).toContain("Das Album erschien 2022 bei AWAL.");
    expect(text).not.toContain("[^1]");
    expect(text).toContain("[^2]: Zweite.");
    const body = await partText(file, "word/document.xml");
    expect(body).not.toContain('<w:footnoteReference w:id="1"/>');
    expect(body).toContain(
      '<w:t xml:space="preserve">Das Album erschien 2022 bei AWAL.</w:t></w:r></w:p>'
    );
  });

  it('reads the note number from 45, "45", "[^45]", "^45" and the one-item list a coercer makes of "[^45]"', () => {
    for (const raw of [45, "45", "[^45]", "^45", " [^45]: ", ["^45"]])
      expect(footnoteId(raw), JSON.stringify(raw)).toBe(45);
    for (const raw of [0, -1, "Fn. 45", "45a", ["1", "2"], { id: 45 }, undefined])
      expect(footnoteId(raw), JSON.stringify(raw)).toBeNull();
  });
});

describe("append_section paragraph footnotes", () => {
  it("turns {text, footnote} / {text, footnotes} paragraphs into Word footnotes at their end", async () => {
    const file = await createdPaper("append.docx");
    const result = await run(file, [
      {
        op: "append_section",
        heading: "Fazit",
        paragraphs: [
          "Ohne Beleg.",
          { text: "Ein Beleg.", footnote: "Quelle A." },
          { type: "paragraph", text: "Zwei Belege.", footnotes: ["Quelle B.", "Quelle C."] }
        ]
      }
    ]);
    expect(result.failed).toEqual([]);
    expect(result.ignored).toBeUndefined();
    expect(result.changes[0]).toBe(
      'appended "Fazit" + 3 paragraph(s) with footnote(s) [^2], [^3], [^4]'
    );
    const text = await readView(file);
    expect(text).toContain("Ein Beleg.[^2]");
    expect(text).toContain("Zwei Belege.[^3][^4]");
    expect(text).toContain("[^4]: Quelle C.");
  });

  it("fails the op when a paragraph carries a key it cannot apply", async () => {
    const file = await createdPaper("append-bad.docx");
    const result = await run(file, [
      {
        op: "append_section",
        paragraphs: [{ text: "Zentriert.", footnote: "Q.", alignment: "center" }]
      }
    ]);
    expect(result.written).toBe(false);
    expect(result.failed[0]?.reason).toBe(
      'a paragraph is "text" or {text, footnote?, footnotes?} — alignment cannot be applied there'
    );
  });
});
