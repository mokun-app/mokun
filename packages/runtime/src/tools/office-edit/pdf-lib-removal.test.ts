import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import {
  decodePDFRawStream,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts
} from "@cantoo/pdf-lib";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { editDocument } from "./edit-document.js";
import { pdfLibEdit } from "./pdf-lib-engine.js";
import { xmpVerdict } from "./pdf-xmp.js";

vi.mock("../document/platform-services.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../document/platform-services.js")>()),
  rasterizePdfPages: async (_file: string, pages: number[], options: { outDir: string }) => {
    const rendered = [];
    for (const page of pages) {
      const target = path.join(options.outDir, `page-${page}.png`);
      await sharp({ create: { width: 200, height: 200, channels: 3, background: "#ffffff" } })
        .png()
        .toFile(target);
      rendered.push({ page, path: target });
    }
    return { pages: rendered, engine: "test", sized: true };
  }
}));

const PAGE_TEXT = "ZEBRAQUARTZ";
const FIELD_TEXT = "MARMOTOPAL";

/** Two pages; page 2 holds the text and a filled form field, page 1 links to page 2. */
async function twoPagePdf(dir: string): Promise<string> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const first = doc.addPage();
  first.drawText("public page", { x: 50, y: 500, font });
  const second = doc.addPage();
  second.drawText(PAGE_TEXT, { x: 50, y: 500, font });
  const field = doc.getForm().createTextField("note");
  field.setText(FIELD_TEXT);
  field.addToPage(second, { x: 50, y: 300, width: 200, height: 30, font });
  const link = doc.context.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [50, 400, 200, 420],
    Dest: [second.ref, "Fit"]
  });
  first.node.set(PDFName.of("Annots"), doc.context.obj([doc.context.register(link)]));
  const file = path.join(dir, "in.pdf");
  await writeFile(file, await doc.save());
  return file;
}

/** Whether `word` occurs in any object of the file, reachable or not, streams decompressed. */
async function fileContains(file: string, word: string): Promise<boolean> {
  const doc = await PDFDocument.load(await readFile(file), { updateMetadata: false });
  const hex = Buffer.from(word, "latin1").toString("hex").toUpperCase();
  const utf16 = Buffer.from(word, "utf16le").swap16().toString("hex").toUpperCase();
  return doc.context.enumerateIndirectObjects().some(([, object]) => {
    const text =
      object instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(object).decode()).toString("latin1")
        : object instanceof PDFString
          ? object.asString()
          : object.toString();
    return [word, hex, utf16].some((needle) => text.includes(needle));
  });
}

describe("pdf-lib engine: removed content leaves the file", () => {
  for (const [label, ops] of [
    ["delete_pages", [{ op: "delete_pages", pages: "2" }]],
    ["redact", [{ op: "redact", pages: "2" }]],
    [
      "reorder then delete_pages",
      [
        { op: "reorder", order: [2, 1] },
        { op: "delete_pages", pages: "1" }
      ]
    ]
  ] as const) {
    it(`${label} keeps neither the page text nor its field value`, async () => {
      const dir = await makeTempDir("mokun-pdf-removal-");
      const file = await twoPagePdf(dir);
      expect(await fileContains(file, PAGE_TEXT)).toBe(true);
      const out = path.join(dir, "out.pdf");
      const result = await pdfLibEdit(file, out, ops);
      expect(result.failed).toEqual([]);
      expect(await fileContains(out, PAGE_TEXT)).toBe(false);
      expect(await fileContains(out, FIELD_TEXT)).toBe(false);
      const saved = await PDFDocument.load(await readFile(out));
      expect(saved.getForm().getFields()).toHaveLength(0);
    }, 60_000);
  }

  it("reorder keeps the form field and the text of every page", async () => {
    const dir = await makeTempDir("mokun-pdf-reorder-");
    const file = await twoPagePdf(dir);
    const out = path.join(dir, "out.pdf");
    await pdfLibEdit(file, out, [{ op: "reorder", order: [2, 1] }]);
    expect(await fileContains(out, PAGE_TEXT)).toBe(true);
    const saved = await PDFDocument.load(await readFile(out));
    expect(saved.getForm().getTextField("note").getText()).toBe(FIELD_TEXT);
    expect(saved.getPage(0).node.Annots()?.size()).toBe(1);
  }, 60_000);
});

describe("pdf-lib engine: extracted pages", () => {
  it("leave behind a page that a kept page only links to", async () => {
    const dir = await makeTempDir("mokun-pdf-extract-");
    const file = await twoPagePdf(dir);
    const part = path.join(dir, "part.pdf");
    const result = await pdfLibEdit(file, path.join(dir, "unused.pdf"), [
      { op: "extract_pages", pages: "1", out: part }
    ]);
    expect(result.failed).toEqual([]);
    expect(await fileContains(part, "public page")).toBe(true);
    expect(await fileContains(part, PAGE_TEXT)).toBe(false);
    expect(await fileContains(part, FIELD_TEXT)).toBe(false);
  }, 60_000);
});

describe("pdf-lib engine: redact outside the pages", () => {
  it("cuts the text out of bookmark titles and metadata", async () => {
    const dir = await makeTempDir("mokun-pdf-outline-");
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage().drawText("Offer for QUIMBY", { x: 50, y: 500, font });
    doc.setTitle("Quimby offer");
    const outlines = doc.context.nextRef();
    const item = doc.context.register(
      doc.context.obj({ Title: PDFString.of("Chapter quimby"), Parent: outlines })
    );
    doc.context.assign(
      outlines,
      doc.context.obj({ Type: "Outlines", First: item, Last: item, Count: 1 })
    );
    doc.catalog.set(PDFName.of("Outlines"), outlines);
    const xmp = doc.context.stream("<x:xmpmeta><dc:title>Quimby offer</dc:title></x:xmpmeta>");
    doc.catalog.set(PDFName.of("Metadata"), doc.context.register(xmp));
    const file = path.join(dir, "in.pdf");
    await writeFile(file, await doc.save());

    const out = path.join(dir, "out.pdf");
    const result = await pdfLibEdit(file, out, [{ op: "redact", find: "Quimby" }]);

    expect(result.changes[0]).toContain("bookmark titles and document metadata");
    const saved = await PDFDocument.load(await readFile(out), { updateMetadata: false });
    expect(saved.getTitle()).toBe(" offer");
    expect(saved.catalog.get(PDFName.of("Metadata"))).toBeUndefined();
    for (const word of ["Quimby", "quimby", "QUIMBY"]) {
      expect(await fileContains(out, word)).toBe(false);
    }
  }, 60_000);
});

describe("pdf-lib engine: split without links", () => {
  it("copies each part without reloading the whole document", async () => {
    const dir = await makeTempDir("mokun-pdf-split-");
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    for (const word of ["ONE", "TWO", "THREE"])
      doc.addPage().drawText(word, { x: 50, y: 500, font });
    const file = path.join(dir, "in.pdf");
    await writeFile(file, await doc.save());
    const parts = [1, 2, 3].map((page) => ({
      pages: String(page),
      out: path.join(dir, `part-${page}.pdf`)
    }));
    const load = vi.spyOn(PDFDocument, "load");
    const result = await pdfLibEdit(file, path.join(dir, "unused.pdf"), [{ op: "split", parts }]);
    expect(load).toHaveBeenCalledTimes(1);
    load.mockRestore();
    expect(result.outputs).toHaveLength(3);
    expect(await fileContains(parts[1]!.out, "TWO")).toBe(true);
    expect(await fileContains(parts[1]!.out, "ONE")).toBe(false);
  }, 60_000);
});

describe("pdf-lib engine: redact leaves structured values and markup alone", () => {
  async function datedPdf(dir: string): Promise<string> {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.setCreationDate(new Date("2026-12-12T12:12:12Z"));
    doc.setModificationDate(new Date("2026-12-12T12:12:12Z"));
    doc.setTitle("Plan 2026");
    const xmp = doc.context.stream(
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><xmp:CreateDate>2026-12-12T12:12:12Z</xmp:CreateDate></x:xmpmeta>'
    );
    doc.catalog.set(PDFName.of("Metadata"), doc.context.register(xmp));
    const file = path.join(dir, "in.pdf");
    await writeFile(file, await doc.save());
    return file;
  }

  it("keeps the dates and reports a match outside the pages as a failed redaction", async () => {
    const dir = await makeTempDir("mokun-pdf-dates-");
    const file = await datedPdf(dir);
    const out = path.join(dir, "out.pdf");
    const result = await pdfLibEdit(file, out, [{ op: "redact", find: "2026" }]);
    expect(result.failed[0]?.reason).toContain("no page was redacted");
    expect(result.changes).toEqual(['removed "2026" from document metadata']);
    const saved = await PDFDocument.load(await readFile(out), { updateMetadata: false });
    expect(saved.getTitle()).toBe("Plan ");
    expect(saved.getCreationDate()?.toISOString()).toBe("2026-12-12T12:12:12.000Z");
    expect(saved.getModificationDate()?.toISOString()).toBe("2026-12-12T12:12:12.000Z");
    expect(saved.catalog.get(PDFName.of("Metadata"))).toBeDefined();
  }, 60_000);

  it.each(["adobe", "CreateDate", "xmpmeta"])(
    "does not take markup such as %s for document text",
    async (find) => {
      const dir = await makeTempDir("mokun-pdf-markup-");
      const file = await datedPdf(dir);
      const result = await pdfLibEdit(file, path.join(dir, "out.pdf"), [{ op: "redact", find }]);
      expect(result.changes).toEqual([]);
      expect(result.written).toBe(false);
    },
    60_000
  );
});

/** A packet as XMP writers wrap it, in `encoding`, after some leading whitespace. */
function wrappedPacket(encoding: "utf8" | "utf16le" | "utf16be" | "utf32be", bom = false) {
  const xml =
    (bom ? "\uFEFF" : "") +
    '\n <?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator><rdf:Seq><rdf:li>Jonas Beispiel</rdf:li>' +
    '</rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>\n<?xpacket end="w"?>';
  if (encoding === "utf8") return Buffer.from(xml, "utf8");
  if (encoding === "utf16le") return Buffer.from(xml, "utf16le");
  if (encoding === "utf16be") return Buffer.from(xml, "utf16le").swap16();
  const out = Buffer.alloc([...xml].length * 4);
  [...xml].forEach((char, i) => out.writeUInt32BE(char.codePointAt(0)!, i * 4));
  return out;
}

describe("XMP packets", () => {
  it.each([
    ["utf8", false],
    ["utf8", true],
    ["utf16le", false],
    ["utf16le", true],
    ["utf16be", false],
    ["utf16be", true],
    ["utf32be", false]
  ] as const)("are read by value in %s (byte order mark: %s)", (encoding, bom) => {
    const packet = wrappedPacket(encoding, bom);
    expect(xmpVerdict(packet, /jonas beispiel/i)).toBe("says");
    expect(xmpVerdict(packet, /rdf/i)).toBe("silent");
    expect(xmpVerdict(packet, /adobe/i)).toBe("silent");
  });

  it.each([
    ["a document type", '<!DOCTYPE x [<!ENTITY a "Jo">]><x>&a;&a;</x>'],
    ["another encoding", '<?xml version="1.0" encoding="utf-7"?><x>Jo</x>'],
    ["an unclosed element", "<x><y>Jo</x>"],
    ["an unknown entity", "<x>&nbsp;Jo</x>"],
    ["plain text", "Jo"]
  ])("are unreadable with %s", (_label, text) => {
    expect(xmpVerdict(Buffer.from(text), /jo/i)).toBe("unreadable");
  });
});

describe("pdf-lib engine: redact and the XMP packet", () => {
  async function packetPdf(dir: string, packet: Buffer): Promise<string> {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    doc.addPage().drawText("Signed by Jonas Beispiel, rdf", { x: 50, y: 500, font });
    doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream(packet)));
    const file = path.join(dir, "in.pdf");
    await writeFile(file, await doc.save());
    return file;
  }

  async function redact(packet: Buffer, find: string) {
    const dir = await makeTempDir("mokun-pdf-xmp-");
    const out = path.join(dir, "out.pdf");
    const result = await pdfLibEdit(await packetPdf(dir, packet), out, [{ op: "redact", find }]);
    const saved = await PDFDocument.load(await readFile(out), { updateMetadata: false });
    const xmp = saved.catalog.lookup(PDFName.of("Metadata"));
    const kept = xmp instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(xmp).decode()) : null;
    return { result, kept };
  }

  it("drops a UTF-16 packet that names the redacted author", async () => {
    const { result, kept } = await redact(wrappedPacket("utf16le", true), "Jonas Beispiel");
    expect(result.failed).toEqual([]);
    expect(result.changes[0]).toContain("also removed from document metadata");
    expect(kept).toBeNull();
  }, 60_000);

  it("keeps a UTF-16 packet that only spells the text in markup", async () => {
    const packet = wrappedPacket("utf16le", true);
    const { result, kept } = await redact(packet, "rdf");
    expect(result.failed).toEqual([]);
    expect(kept).toEqual(packet);
  }, 60_000);

  it("applies the redaction and notes a packet it cannot read", async () => {
    const garbage = Buffer.from([0xc3, 0x28, 0x00, 0xff, 0x51, 0x3c, 0x80, 0x81]);
    const { result, kept } = await redact(garbage, "Beispiel");
    expect(result.changes[0]).toContain("redacted 1 match");
    expect(result.failed).toEqual([]);
    expect(result.notes).toEqual([
      'Note: the document metadata (XMP) could not be read, so it was not checked for "Beispiel" and was left as it is.'
    ]);
    expect(kept).toEqual(garbage);
  }, 60_000);

  it("hands the note to the edit outcome without a failed op", async () => {
    const dir = await makeTempDir("mokun-pdf-xmp-outcome-");
    const file = await packetPdf(dir, Buffer.from([0xc3, 0x28, 0x00, 0xff]));
    const outcome = await editDocument(file, [{ op: "redact", find: "Beispiel" }], {
      beforeWrite: () => {},
      pdfEngine: "pdf-lib"
    });
    expect(outcome).toMatchObject({
      failed: [],
      written: true,
      note: expect.stringContaining("could not be read")
    });
  }, 60_000);

  it("still fails when nothing is found and the packet cannot be read", async () => {
    const dir = await makeTempDir("mokun-pdf-xmp-missing-");
    const file = await packetPdf(dir, Buffer.from([0xc3, 0x28, 0x00, 0xff]));
    const out = path.join(dir, "out.pdf");
    const result = await pdfLibEdit(file, out, [{ op: "redact", find: "Quimby" }]);
    expect(result.failed[0]?.reason).toContain("was not found in the text layer");
    expect(result.changes).toEqual([]);
    expect(result.notes).toEqual([]);
    expect(result.written).toBe(false);
  }, 60_000);
});

/** A one-page PDF whose Resources dictionary has a stray token, so the parser keeps it as bytes. */
function pdfWithRawResources(): Buffer {
  const content = "BT /F1 12 Tf 20 100 Td (Hallo) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources 6 0 R >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Font << /F1 5 0 R >> /Gen 1.2.3 ] >>"
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return String(at).padStart(10, "0");
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${o} 00000 n \n`).join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

describe("pdf-lib engine: objects the parser kept as bytes", () => {
  it("keeps what only they reference", async () => {
    const dir = await makeTempDir("mokun-pdf-raw-");
    const file = path.join(dir, "in.pdf");
    await writeFile(file, pdfWithRawResources());
    const out = path.join(dir, "out.pdf");
    await pdfLibEdit(file, out, [{ op: "rotate" }]);
    expect(await fileContains(out, "Helvetica")).toBe(true);
  });
});
