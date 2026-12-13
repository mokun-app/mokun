/**
 * Phase 2 acceptance over the Phase 0 corpus: faithful reading of every
 * fixture format, addresses on every unit, golden snapshots so each future
 * extractor change is a reviewed diff (OCR output is engine-dependent and
 * asserted by content instead of snapshotted).
 */
import { copyFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { zipSync } from "fflate";
import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentText } from "../document-extractor.js";
import { clearDocumentArtifactCache } from "./artifact-cache.js";
import { formatDocumentUnit } from "./disclosure.js";
import { extractDocumentArtifact } from "./extract-artifact.js";
import { generateCoworkCorpus, type CoworkCorpus } from "./fixtures/cowork-corpus.js";
import { getPlatformCapabilities } from "./platform-services.js";
import { readDocumentWindow } from "./read-window.js";
import { isActiveArchiveEntry } from "./source-admission.js";
import { openZip } from "./zip-read.js";

let corpus: CoworkCorpus;

beforeAll(async () => {
  clearDocumentArtifactCache();
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-cowork-corpus-"));
}, 120_000);

describe("faithful reading (golden)", () => {
  for (const key of ["xlsx", "csv", "pdf", "pptx", "docx"] as const) {
    it(`${key} matches its golden extraction`, async () => {
      const artifact = await extractDocumentArtifact(corpus.files[key]);
      expect(artifact.extractionOutcome).not.toBe("unavailable");
      expect(artifact.text).toMatchSnapshot();
    });
  }

  it("xlsx: no [object Object], formatted numbers/dates, addresses, hidden + uncalculated marked", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.xlsx);
    expect(artifact.text).not.toContain("[object Object]");
    const kosten = artifact.units.find((unit) => unit.title === "Kosten")!;
    expect(kosten.ref).toBe("Kosten!A1:F8");
    const row5 = kosten.tables![0]!.rows.find((row) => row.row === 5)!;
    expect(row5.ref).toBe("Kosten!A5:F5");
    expect(row5.cells.slice(0, 5)).toEqual([
      "Lizenzkosten",
      "12,500.00 €",
      "13,800.00 €",
      "19%",
      "31.03.2025"
    ]);
    expect(row5.raw?.slice(1, 5)).toEqual([12500, 13800, 0.19, "2025-03-31"]);
    expect(kosten.tables![0]!.headerRow).toBe(3);
    expect(kosten.tables![0]!.hiddenRows).toEqual([6]);
    expect(kosten.tables![0]!.hiddenColumns).toEqual(["F"]);
    expect(kosten.text).toContain("=C4+C5");
    expect(kosten.text).toContain("uncalculated");
    // Merged title renders once, not across A1:E1.
    expect(
      kosten.tables![0]!.rows[0]!.cells.filter((cell) => cell.includes("Kostenübersicht"))
    ).toHaveLength(1);
    const intern = artifact.units.find((unit) => unit.title === "Intern")!;
    expect(intern.hidden).toBe(true);
    expect(artifact.units.map((unit) => unit.title)).toEqual(["Kosten", "Intern", "Plan 2026"]);
  });

  it("csv: Windows-1252, ; delimiter and decimal comma keep raw numbers", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.csv);
    const table = artifact.units[0]!.tables![0]!;
    expect(table.rows[1]!.cells).toEqual(["02.01.2025", "Softwarehaus GmbH", "1.234,50"]);
    expect(table.rows[1]!.raw?.[2]).toBe(1234.5);
    expect(table.rows[3]!.cells[1]).toBe("Müller; Söhne");
    expect(artifact.text).toContain("decimal comma");
  });

  it("pdf: page markers, two columns in reading order, table as grid", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.pdf);
    expect(artifact.units.map((unit) => unit.ref)).toEqual(["p=1", "p=2"]);
    const page1 = artifact.units[0]!.text;
    expect(page1.indexOf("werden im Budget")).toBeLessThan(page1.indexOf("The annual report"));
    expect(artifact.units[0]!.tables?.[0]?.rows[1]?.cells).toEqual([
      "Lizenzen",
      "12.500",
      "13.800"
    ]);
  });

  it("pptx: slide refs, table grid, chart series, notes", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.pptx);
    expect(artifact.units.map((unit) => unit.ref)).toEqual(["slide=1", "slide=2", "slide=3"]);
    expect(artifact.units[0]!.text).toContain("Sprechernotiz");
    expect(artifact.units[1]!.tables?.[0]?.rows[1]?.cells).toEqual([
      "Lizenzen",
      "13.800",
      "15.180"
    ]);
    const chart = artifact.units[2]!.tables?.[0];
    expect(chart?.rows[0]?.cells).toEqual(["Category", "2025", "2026"]);
    expect(chart?.rows[1]?.cells).toEqual(["Lizenzen", "13800", "15180"]);
  });

  it("docx: sections, table grid, header/footer, footnote and comment marked", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.docx);
    expect(artifact.units[0]!.title).toBe("Rahmenvertrag Software");
    expect(artifact.units[1]!.tables?.[0]?.rows.map((row) => row.cells)).toEqual([
      ["Leistung", "Preis"],
      ["Support", "2.400 €"],
      ["Updates inklusive", ""]
    ]);
    expect(artifact.text).toContain("[header] Rahmenvertrag – vertraulich");
    expect(artifact.text).toContain("[^1]: Netto, zzgl. MwSt.");
    expect(artifact.text).toContain("[comment 0 by Einkauf]: Preis prüfen");
  });

  it("mixed PDF: text page kept, only the scanned page OCR'd", async () => {
    const caps = await getPlatformCapabilities();
    if (!corpus.hasScan || !caps.ocr.available) return;
    const artifact = await extractDocumentArtifact(corpus.files.mixedPdf);
    expect(artifact.units[0]!.ocr).toBeUndefined();
    expect(artifact.units[0]!.text).toContain("Deckblatt");
    expect(artifact.units[1]!.ocr).toBe(true);
    expect(artifact.units[1]!.text).toMatch(/Rechnung Nr\. 4711/);
  });

  it("flat projection keeps unit markers and raw text files verbatim", async () => {
    expect((await extractDocumentText(corpus.files.pdf)).text).toContain("[Page 2");
    expect((await extractDocumentText(corpus.files.csv)).text.split(/\r?\n/)[0]).toBe(
      "Datum;Empfänger;Betrag"
    );
    expect(
      (await extractDocumentText(corpus.files.buildNote)).text.startsWith("# Build-Protokoll")
    ).toBe(true);
  });
});

describe("windowed reads", () => {
  it("reads a sheet range with its header row and a continuation ref", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.xlsx);
    const window = readDocumentWindow(artifact, {
      file: "Lizenzen.xlsx",
      anchor: { kind: "range", sheet: "Kosten", range: "A5:C5" }
    });
    expect(window).toContain("| 3 | Posten | 2024 | 2025 |");
    expect(window).toContain("| 5 | Lizenzkosten | 12,500.00 € | 13,800.00 € |");
    expect(window).not.toContain("Hardware");
    const plan = readDocumentWindow(artifact, {
      file: "Lizenzen.xlsx",
      anchor: { kind: "range", sheet: "plan 2026", range: "A1:B13" },
      maxChars: 120
    });
    expect(plan).toMatch(
      /\[more: workspace_read \{"ref":"Lizenzen\.xlsx#'Plan 2026'!A\d+:B13"\}\]/
    );
  });

  it("reads pages, tables and line offsets; reports unknown units honestly", async () => {
    const pdf = await extractDocumentArtifact(corpus.files.pdf);
    const page2 = readDocumentWindow(pdf, {
      file: "Bericht.pdf",
      anchor: { kind: "page", from: 2, to: 2 }
    });
    expect(page2).toContain("Anhang");
    expect(page2).not.toContain("Jahresbericht fasst");
    expect(
      readDocumentWindow(pdf, { file: "Bericht.pdf", anchor: { kind: "page", from: 9, to: 9 } })
    ).toMatch(/^Error: Bericht\.pdf has no page 9/);
    const docx = await extractDocumentArtifact(corpus.files.docx);
    expect(
      readDocumentWindow(docx, { file: "Vertrag.docx", anchor: { kind: "table", index: 1 } })
    ).toContain("| Support | 2.400 € |");
    // A numbered unit of a deck is its slide, whatever word named it ("Folie 2").
    const deck = await extractDocumentArtifact(corpus.files.pptx);
    const slide2 = deck.units.find((unit) => unit.kind === "slide" && unit.index === 2)!;
    expect(
      readDocumentWindow(deck, { file: "Deck.pptx", anchor: { kind: "page", from: 2, to: 2 } })
    ).toContain(
      slide2.text
        .split("\n")
        .find((line) => line.trim())!
        .trim()
    );
    const lines = readDocumentWindow(pdf, { file: "Bericht.pdf", offset: 1, limit: 3 });
    expect(lines).toContain("lines 1–3 of");
    expect(lines).toContain('[more: workspace_read {"ref":"Bericht.pdf#offset=4"}]');
  });

  it("a whole-document read past the budget continues at the next unit (or line)", async () => {
    const pdf = await extractDocumentArtifact(corpus.files.pdf);
    const pageOne = formatDocumentUnit(pdf.units[0]!).length;
    const first = readDocumentWindow(pdf, { file: "Bericht.pdf", maxChars: pageOne + 5 });
    expect(first).toContain('[more: workspace_read {"ref":"Bericht.pdf#p=2"}]');
    // A single unit larger than the window is cut with a line continuation.
    const cut = readDocumentWindow(pdf, { file: "Bericht.pdf", maxChars: 200 });
    expect(cut).toMatch(/\[more: workspace_read \{"ref":"Bericht\.pdf#offset=\d+"\}\]/);
  });
});

describe("source admission", () => {
  it("classifies Office chart data packages as data and OLE/macro/ActiveX parts as active", async () => {
    expect(isActiveArchiveEntry("ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx")).toBe(false);
    expect(isActiveArchiveEntry("ppt/embeddings/")).toBe(false);
    expect(isActiveArchiveEntry("word/media/image1.png")).toBe(false);
    expect(isActiveArchiveEntry("ppt/embeddings/oleObject1.bin")).toBe(true);
    expect(isActiveArchiveEntry("xl/vbaProject.bin")).toBe(true);
    expect(isActiveArchiveEntry("word/activeX/activeX1.xml")).toBe(true);
    expect(isActiveArchiveEntry("payload/run.exe")).toBe(true);
    const artifact = await extractDocumentArtifact(corpus.files.pptx);
    expect(artifact.extractionOutcome).toBe("complete");
  });

  it("reads a deck with an embedded OLE object and names the part it did not open", async () => {
    const deck = path.join(corpus.root, "with-ole.pptx");
    await copyFile(corpus.files.pptx, deck);
    const zip = await openZip(deck, () => true);
    const parts: Record<string, Uint8Array> = {};
    for (const name of zip.names) parts[name] = zip.bytes(name)!;
    parts["ppt/embeddings/oleObject1.bin"] = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]);
    await writeFile(deck, zipSync(parts));
    const artifact = await extractDocumentArtifact(deck);
    expect(artifact.extractionOutcome).toBe("partial");
    expect(artifact.units.length).toBeGreaterThan(0);
    expect(artifact.limitation?.code).toBe("active_parts_excluded");
    expect(artifact.limitation?.message).toContain("oleObject1.bin");
  });

  it("caches by (path, size, mtime): an edited file is re-extracted", async () => {
    const file = path.join(corpus.root, "edit-me.md");
    await writeFile(file, "first");
    const a = await extractDocumentArtifact(file);
    expect(await extractDocumentArtifact(file)).toBe(a);
    await new Promise((resolve) => setTimeout(resolve, 15));
    await writeFile(file, "second version");
    expect((await extractDocumentArtifact(file)).text).toContain("second version");
  });
});
