import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import { buildMinimalPdf, type PdfPageSpec } from "../document/fixtures/minimal-pdf.js";
import { openPdfDocument } from "../document/pdfjs-loader.js";
import {
  getPlatformCapabilities,
  resetPlatformCapabilities
} from "../document/platform-services.js";
import { editDocument, type EditDocumentOutcome } from "./edit-document.js";
import { planPdfOps } from "./pdf-ops.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REAL_HELPER = path.resolve(HERE, "../../../../platform-helper/.build/release/mokun-platform");

function pages(count: number, extra: Partial<PdfPageSpec> = {}): PdfPageSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    texts: [{ x: 72, y: 700, size: 14, text: `Seite ${i + 1} Vertrag Mustermann GmbH` }],
    ...(i === 0 ? extra : {})
  }));
}

async function pdfFile(dir: string, name: string, specs: PdfPageSpec[]): Promise<string> {
  const file = path.join(dir, name);
  await writeFile(file, buildMinimalPdf(specs));
  return file;
}

describe("PDF ops planning", () => {
  it("maps aliases, resolves merge refs with page anchors and names split parts next to the file", async () => {
    const dir = await makeTempDir("mokun-pdf-plan-");
    const file = await pdfFile(dir, "Bericht.pdf", pages(5));
    await writeFile(path.join(dir, "Bericht (part 1).pdf"), "taken");
    const plan = await planPdfOps(
      file,
      [
        { op: "combine", inputs: ["Anhang.pdf", "Scan.pdf#p=2-3", "fehlt.pdf"] },
        { op: "split", every: 2 },
        { op: "extract", pages: "p=2-4" },
        { op: "page numbers" },
        { op: "encrypt" }
      ],
      (ref) => (ref === "fehlt.pdf" ? null : path.join(dir, ref))
    );
    expect(plan.ops[0]).toEqual({ op: "merge", paths: [path.join(dir, "Anhang.pdf")] });
    expect(plan.ops[1]).toEqual({ op: "merge", paths: [path.join(dir, "Scan.pdf")], pages: "2-3" });
    expect(plan.sources.slice(0, 3)).toEqual([0, 0, 1]);
    const split = plan.ops[2] as { parts: Array<{ pages: string; out: string }> };
    expect(split.parts.map((p) => p.pages)).toEqual(["1-2", "3-4", "5-5"]);
    // An existing "(part 1)" is never overwritten.
    expect(path.basename(split.parts[0]!.out)).toBe("Bericht (part 1 2).pdf");
    expect(plan.ops[3]).toMatchObject({ op: "extract_pages", pages: "2-4" });
    expect(plan.ops[4]).toEqual({ op: "stamp_page_numbers" });
    expect(plan.outputs).toHaveLength(4);
    expect(plan.failed.map((f) => [f.index, f.op])).toEqual([
      [0, "merge"],
      [4, "encrypt"]
    ]);
  }, 60_000);
});

describe("PDF form fields in the document plane", () => {
  it("lists AcroForm fields on their page with their current value", async () => {
    const dir = await makeTempDir("mokun-pdf-form-");
    const file = await pdfFile(
      dir,
      "Antrag.pdf",
      pages(1, {
        fields: [
          { name: "Name", kind: "text", rect: [72, 600, 300, 620], value: "Erika Muster" },
          { name: "Ort", kind: "text", rect: [72, 560, 300, 580] },
          { name: "Zustimmung", kind: "checkbox", rect: [72, 520, 84, 532] }
        ]
      })
    );
    const artifact = await extractDocumentArtifact(file);
    const text = artifact.units[0]!.text;
    expect(text).toContain("[form fields]");
    expect(text).toContain('Name (text) = "Erika Muster"');
    expect(text).toContain("Ort (text) = (empty)");
    expect(text).toContain("Zustimmung (checkbox) = off");
  }, 60_000);
});

describe("edit_document — image-only PDF without any OCR engine", () => {
  const previous = {
    helper: process.env.MOKUN_PLATFORM_HELPER,
    models: process.env.MOKUN_OCR_MODEL_DIR
  };
  beforeAll(() => {
    process.env.MOKUN_PLATFORM_HELPER = path.join(HERE, "no-such-helper");
    process.env.MOKUN_OCR_MODEL_DIR = path.join(HERE, "no-such-models");
    resetPlatformCapabilities();
  });
  afterAll(() => {
    for (const [key, value] of [
      ["MOKUN_PLATFORM_HELPER", previous.helper],
      ["MOKUN_OCR_MODEL_DIR", previous.models]
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    resetPlatformCapabilities();
  });

  it("keeps an edit whose output has no text layer (the open check never needs OCR)", async () => {
    const dir = await makeTempDir("mokun-pdf-imageonly-");
    const { default: sharp } = await import("sharp");
    const bytes = await sharp({
      create: { width: 80, height: 100, channels: 3, background: { r: 240, g: 240, b: 240 } }
    })
      .jpeg()
      .toBuffer();
    const file = await pdfFile(dir, "Scan.pdf", [{ jpeg: { bytes, width: 80, height: 100 } }]);
    const result = await editDocument(file, [{ op: "rotate", pages: "1", degrees: 90 }], {
      beforeWrite: () => {},
      pdfEngine: "pdf-lib"
    });
    expect(result).not.toHaveProperty("error");
    expect(result).toMatchObject({ written: true, failed: [] });
  }, 60_000);
});

const HELPER_BUILT = process.platform === "darwin" && existsSync(REAL_HELPER);
const ENGINES = [
  { engine: "pdf-lib" as const, skip: false },
  { engine: "helper" as const, skip: !HELPER_BUILT }
];

// One op contract, two engines: the macOS helper (PDFKit) and the portable pdf-lib engine.
for (const { engine, skip } of ENGINES)
  describe.skipIf(skip)(`edit_document — PDF on the ${engine} engine`, () => {
    const previous = process.env.MOKUN_PLATFORM_HELPER;
    beforeAll(() => {
      // The real helper also rasterizes redacted pages for the pdf-lib engine when it is built.
      if (HELPER_BUILT) process.env.MOKUN_PLATFORM_HELPER = REAL_HELPER;
      resetPlatformCapabilities();
    });
    afterAll(() => {
      if (previous === undefined) delete process.env.MOKUN_PLATFORM_HELPER;
      else process.env.MOKUN_PLATFORM_HELPER = previous;
      resetPlatformCapabilities();
    });

    async function run(file: string, ops: unknown, resolveInput?: (ref: string) => string | null) {
      const writes: string[] = [];
      const result = await editDocument(file, ops, {
        beforeWrite: (t) => writes.push(t),
        pdfEngine: engine,
        ...(resolveInput ? { resolveInput } : {})
      });
      if ("error" in result) throw new Error(result.error);
      return { result: result as EditDocumentOutcome, writes };
    }

    async function pageTexts(file: string): Promise<string[]> {
      const artifact = await extractDocumentArtifact(file);
      return artifact.units.map((u) => u.text);
    }

    it("merges, deletes and reorders pages, checkpointing the source first", async () => {
      const dir = await makeTempDir("mokun-pdf-edit-");
      const file = await pdfFile(dir, "Vertrag.pdf", pages(3));
      await pdfFile(dir, "Anhang.pdf", [
        { texts: [{ x: 72, y: 700, text: "Anhang A Preisliste" }] },
        { texts: [{ x: 72, y: 700, text: "Anhang B Fristen" }] }
      ]);
      const { result, writes } = await run(
        file,
        [
          { op: "merge", inputs: ["Anhang.pdf#p=2"] },
          { op: "delete_pages", pages: "2" },
          { op: "reorder", order: [3, 1, 2] }
        ],
        (ref) => path.join(dir, ref)
      );
      expect(result.written).toBe(true);
      expect(result.failed).toEqual([]);
      expect(writes).toEqual([file]);
      const texts = await pageTexts(file);
      expect(texts).toHaveLength(3);
      expect(texts[0]).toContain("Anhang B Fristen");
      expect(texts[1]).toContain("Seite 1");
      expect(texts[2]).toContain("Seite 3");
    }, 60_000);

    it("splits into new files without rewriting the source", async () => {
      const dir = await makeTempDir("mokun-pdf-split-");
      const file = await pdfFile(dir, "Scan.pdf", pages(4));
      const before = await readFile(file);
      const { result, writes } = await run(file, [{ op: "split", every: 2 }]);
      expect(result.written).toBe(false);
      expect(result.extraOutputs?.map((o) => path.basename(o))).toEqual([
        "Scan (part 1).pdf",
        "Scan (part 2).pdf"
      ]);
      expect(writes).toEqual([file, ...result.extraOutputs!]);
      expect(await readFile(file)).toEqual(before);
      expect(await pageTexts(result.extraOutputs![1]!)).toEqual([
        expect.stringContaining("Seite 3"),
        expect.stringContaining("Seite 4")
      ]);
    }, 60_000);

    it("fills form fields and reports unknown names with the real ones", async () => {
      const dir = await makeTempDir("mokun-pdf-fill-");
      const file = await pdfFile(
        dir,
        "Antrag.pdf",
        pages(1, {
          fields: [
            { name: "Name", kind: "text", rect: [72, 600, 300, 620] },
            { name: "Zustimmung", kind: "checkbox", rect: [72, 520, 84, 532] }
          ]
        })
      );
      const { result } = await run(file, [
        { op: "fill_form", values: { Name: "Erika Muster", Zustimmung: "ja", Telefon: "0" } }
      ]);
      expect(result.written).toBe(true);
      expect(result.changes.join(" ")).toContain("Name");
      expect(result.failed[0]?.reason).toContain("Telefon");
      const text = (await pageTexts(file))[0]!;
      expect(text).toContain('Name (text) = "Erika Muster"');
      expect(text).toContain("Zustimmung (checkbox) = on");
    }, 60_000);

    it("stamps page numbers and a watermark, rotates and sets metadata in one write", async () => {
      const dir = await makeTempDir("mokun-pdf-stamp-");
      const file = await pdfFile(dir, "Angebot.pdf", pages(2));
      const { result } = await run(file, [
        { op: "stamp_page_numbers", format: "Seite {n} von {total}" },
        { op: "watermark", text: "ENTWURF" },
        { op: "rotate", pages: "2", degrees: 90 },
        { op: "set_metadata", title: "Angebot 2026", author: "Mokun" }
      ]);
      expect(result.failed).toEqual([]);
      expect(result.changes).toHaveLength(4);
      const texts = await pageTexts(file);
      expect(texts).toHaveLength(2);
      expect(texts[0]).toContain("Seite 1 Vertrag");
    }, 60_000);

    it.skipIf(engine !== "pdf-lib")(
      "refuses only the op whose text the built-in fonts cannot draw",
      async () => {
        const dir = await makeTempDir("mokun-pdf-script-");
        const file = await pdfFile(dir, "Angebot.pdf", pages(1));
        const { result } = await run(file, [
          { op: "watermark", text: "下書き" },
          { op: "set_metadata", title: "Angebot 2026" }
        ]);
        expect(result.failed).toHaveLength(1);
        expect(JSON.stringify(result.failed)).toMatch(/cannot draw \(下 書 き\).*imagePath/);
        expect(result.changes).toHaveLength(1);
      },
      60_000
    );

    it("removes a password the user gave, and says so when it is missing", async () => {
      const { PDFDocument } = await import("@cantoo/pdf-lib");
      const dir = await makeTempDir(`mokun-pdf-decrypt-${engine}-`);
      const locked = await PDFDocument.load(buildMinimalPdf(pages(2)));
      locked.encrypt({ userPassword: "geheim", ownerPassword: "geheim" } as Parameters<
        typeof locked.encrypt
      >[0]);
      const file = path.join(dir, "Geschuetzt.pdf");
      await writeFile(file, await locked.save());
      await expect(run(file, [{ op: "rotate", degrees: 90 }])).rejects.toThrow(
        /password-protected/
      );
      const { result } = await run(file, [{ op: "decrypt_with_password", password: "geheim" }]);
      expect(result.written).toBe(true);
      expect(result.changes[0]).toContain("password protection removed");
      expect((await pageTexts(file)).join("\n")).toContain("Seite 1 Vertrag");
    }, 60_000);

    it("stamps an image watermark and a visual signature, and redacts an area of a scan-like page", async () => {
      const dir = await makeTempDir(`mokun-pdf-stamps-${engine}-`);
      const { default: sharp } = await import("sharp");
      const logo = path.join(dir, "Logo.png");
      await writeFile(
        logo,
        await sharp({
          create: { width: 120, height: 60, channels: 3, background: { r: 30, g: 90, b: 200 } }
        })
          .png()
          .toBuffer()
      );
      const file = await pdfFile(dir, "Vertrag-Stamp.pdf", [
        {
          texts: [
            { x: 72, y: 740, size: 14, text: "Kundennummer 99887766" },
            { x: 72, y: 300, size: 14, text: "Gesamtsumme 4.350 EUR" }
          ]
        },
        { texts: [{ x: 72, y: 700, text: "Seite zwei Unterschrift" }] }
      ]);
      const before = (await readFile(file)).length;
      const { result } = await run(
        file,
        [
          { op: "watermark", image: "Logo.png", pages: "1" },
          { op: "sign", text: "Erika Muster, 01.10.2026", page: 2 },
          { op: "redact", area: { page: 1, x: 0, y: 0, width: 1, height: 0.2 } }
        ],
        (ref) => path.join(dir, ref)
      );
      expect(result.failed).toEqual([]);
      expect(result.changes.join(" ")).toMatch(
        /image watermark on 1 page.*visual signature on page 2 .*not a digital signature.*redacted an area on page\(s\) 1/s
      );
      expect((await readFile(file)).length).toBeGreaterThan(before);
      const texts = await pageTexts(file);
      expect(texts.join("\n")).not.toContain("99887766");
      expect(texts.join("\n")).toContain("Erika Muster");
    }, 120_000);

    it("refuses a watermark image outside the grants or of another type", async () => {
      const dir = await makeTempDir(`mokun-pdf-badimage-${engine}-`);
      const file = await pdfFile(dir, "A.pdf", pages(1));
      const { result } = await run(file, [{ op: "watermark", image: "nope.gif" }], () => null);
      expect(result.written).toBe(false);
      expect(result.failed[0]?.reason).toContain("image not found or not a PNG/JPEG");
    }, 60_000);

    it("redacts by burning the matches out of the text layer", async () => {
      const dir = await makeTempDir("mokun-pdf-redact-");
      const file = await pdfFile(dir, "Akte.pdf", pages(2));
      const { result } = await run(file, [{ op: "redact", find: "Mustermann" }]);
      expect(result.written).toBe(true);
      expect(result.changes.join(" ")).toContain("those pages are now images");
      // The redacted pages are images, so the text layer itself must be empty (no OCR needed to prove it).
      const doc = await openPdfDocument(new Uint8Array(await readFile(file)));
      try {
        for (let p = 1; p <= doc.numPages; p++) {
          const content = await (await doc.getPage(p)).getTextContent();
          expect(content.items.map((item) => item.str ?? "").join("")).toBe("");
        }
      } finally {
        await doc.destroy();
      }
      // Reading the burned pages back needs an OCR engine; with one, the match must be gone.
      if ((await getPlatformCapabilities()).ocr.available) {
        const artifact = await extractDocumentArtifact(file);
        expect(artifact.units.map((u) => u.text).join("\n")).not.toContain("Mustermann");
      }
    }, 60_000);
  });
