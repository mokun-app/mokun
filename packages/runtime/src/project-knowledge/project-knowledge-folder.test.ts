/**
 * Phase 3 knowledge acceptance over the Phase 0 corpus in a granted folder:
 * whole documents indexed with row-with-context chunks and refs, file cards,
 * RRF union (an FTS-only hit survives a vector lane that misses it), trigram
 * compound matches, no purge of other source sets, build/ kept in folders,
 * progress with a measured ETA, pause and query-driven priority.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { getPlatformCapabilities } from "../tools/document/platform-capabilities.js";
import {
  generateCoworkCorpus,
  type CoworkCorpus
} from "../tools/document/fixtures/cowork-corpus.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { FolderIndexProgressTracker } from "./project-knowledge-progress.js";
import { type FolderIndexProgress } from "./project-knowledge-progress-types.js";
import { toTrigramQuery, toWordFtsQuery, trigramTerms } from "./project-knowledge-search.js";

/** Vectors that never point at anything the lexical lanes find (orthogonal noise). */
const noiseProvider: EmbeddingProvider = {
  id: "noise-test",
  dimensions: 4,
  isReady: () => true,
  warmup: async () => {},
  embed: async (texts, kind) =>
    texts.map((text) =>
      kind === "query"
        ? [0, 0, 0, 1]
        : text.includes("Wartungsvertrag")
          ? [0, 0, 0, 1]
          : [1, 0, 0, 0]
    )
};

let corpus: CoworkCorpus;
let index: ProjectKnowledgeIndex;
const progress: FolderIndexProgress[] = [];

beforeAll(async () => {
  corpus = await generateCoworkCorpus(await makeTempDir("mokun-knowledge-folder-"));
  writeFileSync(path.join(corpus.root, "Notiz.md"), "Die Softwarelizenzkosten sind gestiegen.\n");
  writeFileSync(
    path.join(corpus.root, "Vergabe.ics"),
    "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20251015T100000\r\nSUMMARY:Vergabeentscheidung Wartung\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
  );
  writeFileSync(
    path.join(corpus.root, "Export.bin"),
    Buffer.from([0, 1, 2, 3, 0, 0, 255, 254, 0, 7])
  );
  writeFileSync(path.join(corpus.root, ".env"), "SERVICE_TOKEN=sk-test-INVENTEDINVENTED0001\n");
  writeFileSync(
    path.join(corpus.root, "server.pem"),
    "-----BEGIN CERTIFICATE-----\nMIIBinvented\n"
  );
  writeFileSync(
    path.join(corpus.root, "Zugang.md"),
    "Der Zugang zum Ticketsystem nutzt api_key=sk-test-INVENTEDINVENTED0002 seit März.\n"
  );
  const workspace = await makeTempDir("mokun-knowledge-ws-");
  index = new ProjectKnowledgeIndex({
    workspaceRoot: workspace,
    embeddingProvider: noiseProvider,
    embeddingsEnabled: true
  });
  const tracker = new FolderIndexProgressTracker((p) => progress.push(p));
  await index.sync([{ path: corpus.root, kind: "read-only", label: "Projekt" }], {
    progress: tracker
  });
}, 180_000);

describe("folder knowledge index", () => {
  it("indexes table rows with sheet, header labels and refs", async () => {
    const hits = await index.search("Lizenzkosten 2025", 10);
    const sheetHit = hits.find(
      (hit) => hit.path.endsWith("Lizenzen.xlsx") && hit.ref?.startsWith("Kosten!")
    );
    expect(sheetHit, JSON.stringify(hits.map((h) => [h.path, h.ref]))).toBeDefined();
    expect(sheetHit!.text).toContain(
      "Kosten!A5:F5 · Posten: Lizenzkosten · 2024: 12,500.00 € · 2025: 13,800.00 €"
    );
    expect(sheetHit!.text).toContain("columns: Posten | 2024 | 2025 | Anteil | Stand");
  });

  it("keeps an FTS-only hit that the vector lane misses (RRF union)", async () => {
    // The noise vectors rank only the "Wartungsvertrag" chunks; "4711" is lexical-only.
    // It sits on the scanned page, which exists only where a browser renders it and an OCR engine reads it.
    const hits = await index.search("4711", 5);
    const scanReadable = corpus.hasScan && (await getPlatformCapabilities()).ocr.available;
    expect(
      hits.some((hit) => hit.path.endsWith("Rechnungen.pdf") || hit.text.includes("4711"))
    ).toBe(scanReadable);
    const lexical = await index.search("Rahmenvertrag", 5);
    expect(lexical.some((hit) => hit.path.endsWith("Vertrag.docx"))).toBe(true);
  });

  it("finds a query word inside a German compound (trigram lane)", async () => {
    const hits = await index.search("lizenzkosten", 20);
    expect(hits.some((hit) => hit.path.endsWith("Notiz.md"))).toBe(true);
  });

  it("answers which files are about a topic with file cards", async () => {
    const cards = await index.search("Lizenzkosten", 5, { level: "files" });
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((card) => card.kind === "card")).toBe(true);
    const workbook = cards.find((card) => card.path.endsWith("Lizenzen.xlsx"));
    expect(workbook?.text).toMatch(/File: Projekt\/Lizenzen\.xlsx \(spreadsheet, 3 sheets\)/);
    expect(workbook?.text).toContain("Intern (hidden)");
    expect(workbook?.text).toContain("Dates: 2025-03-31");
  });

  it("gives notes and calendars their file card, and admits text of any extension (2026-10-07)", async () => {
    // A rules note had no card (text was chunked outside the document plane) and `.ics` was never admitted.
    const notes = await index.search("Softwarelizenzkosten", 5, { level: "files" });
    expect(notes.some((card) => card.path.endsWith("Notiz.md"))).toBe(true);
    const calendar = await index.search("Vergabeentscheidung", 5, { level: "files" });
    expect(calendar.some((card) => card.path.endsWith("Vergabe.ics"))).toBe(true);
    expect(
      (await index.search("Vergabeentscheidung", 5)).some((hit) => hit.path.endsWith("Vergabe.ics"))
    ).toBe(true);
    // Binary content of an unknown extension stays out.
    expect(
      (await index.searchFts("Export", 20)).some((hit) => hit.path.endsWith("Export.bin"))
    ).toBe(false);
  });

  it("keeps credential files out and redacts secrets inside the files it reads", async () => {
    const indexed = await index.searchFts("INVENTEDINVENTED0001 MIIBinvented", 20);
    expect(indexed.some((hit) => /\.env$|\.pem$/.test(hit.path))).toBe(false);
    const access = await index.search("Ticketsystem", 5);
    const hit = access.find((candidate) => candidate.path.endsWith("Zugang.md"));
    expect(hit?.text).toContain("api_key=<SECRET>");
    expect(hit?.text).not.toContain("INVENTEDINVENTED0002");
    expect(await index.searchFts("INVENTEDINVENTED0002", 5)).toEqual([]);
  });

  it("scopes a search to one file", async () => {
    const hits = await index.search("Lizenzen", 10, { pathPrefixes: [corpus.files.pptx] });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.path === corpus.files.pptx)).toBe(true);
    expect(hits.some((hit) => hit.ref?.startsWith("slide="))).toBe(true);
  });

  it("indexes build/ inside a user folder", async () => {
    const hits = await index.search("Freigabe", 5);
    expect(hits.some((hit) => hit.path.endsWith(path.join("build", "Protokoll.md")))).toBe(true);
  });

  it("does not purge files a different source set indexed", async () => {
    const other = await makeTempDir("mokun-knowledge-other-");
    writeFileSync(path.join(other, "fremd.md"), "Einzigartiges Stichwort Zebrastreifen.\n");
    const hasOther = async () =>
      (await index.search("Zebrastreifen", 3)).some((hit) => hit.path.endsWith("fremd.md"));
    await index.sync([{ path: other, kind: "read-only" }]);
    expect(await hasOther()).toBe(true);
    // Re-syncing the corpus alone must keep the other set's file.
    await index.sync([{ path: corpus.root, kind: "read-only", label: "Projekt" }]);
    expect(await hasOther()).toBe(true);
  }, 60_000);

  it("reported progress: scan → extract → ready, searchable counts, no errors", () => {
    const last = progress[progress.length - 1]!;
    expect(progress[0]!.stage).toBe("scanning");
    expect(last.stage).toBe("ready");
    expect(last.totalFiles).toBeGreaterThanOrEqual(8);
    expect(last.searchableFiles).toBe(last.totalFiles);
    expect(last.errors.count).toBe(0);
  });
});

describe("query builders", () => {
  it("adds prefix forms for longer words and a trigram conjunction per compound", () => {
    expect(toWordFtsQuery("Lizenz 25")).toBe('"lizenz" OR "lizenz"* OR "25"');
    expect(trigramTerms("Lizenzkosten 2025")).toEqual(["lizenzkosten", "2025"]);
    expect(toTrigramQuery("Lizenz 2025")).toBe(
      '("liz" AND "ize" AND "zen" AND "enz") OR ("202" AND "025")'
    );
    expect(toTrigramQuery("abc")).toBe('("abc")');
    expect(toTrigramQuery("ab")).toBe("");
  });

  it("segments any script instead of keeping only ASCII terms", () => {
    expect(toWordFtsQuery("Café naïve")).toBe('"cafe" OR "cafe"* OR "naive" OR "naive"*');
    expect(toWordFtsQuery("сервер")).toBe('"сервер" OR "сервер"*');
    expect(toWordFtsQuery("로그인을")).toBe('"로그인을" OR "로그인을"*');
    expect(toWordFtsQuery("認証フロー")).toBe('"認証" OR "フロー"');
    expect(trigramTerms("ユーザー認証フロー")).toEqual(["ユーザー", "フロー"]);
  });
});

describe("progress tracker", () => {
  it("measures ETA only after enough samples and reports an OCR reason", () => {
    let now = 0;
    const seen: FolderIndexProgress[] = [];
    const tracker = new FolderIndexProgressTracker(
      (p) => seen.push(p),
      () => (now += 1_000)
    );
    tracker.beginScan();
    tracker.endScan(10);
    tracker.fileDone("a.pdf", { status: "indexed", extractMs: 5_000, ocrPages: 10 });
    expect(tracker.snapshot().etaSeconds).toBeNull();
    tracker.fileDone("b.pdf", { status: "indexed", extractMs: 5_000 });
    tracker.fileDone("c.pdf", { status: "indexed", extractMs: 5_000 });
    expect(tracker.snapshot().etaSeconds).toBe(35);
    expect(tracker.snapshot().reason).toEqual({
      kind: "ocr",
      files: 1,
      pages: 10,
      secPerPage: 0.5
    });
    tracker.fileDone("d.pdf", { status: "error", error: "damaged" });
    expect(tracker.snapshot().errors).toEqual({ count: 1, first: ["d.pdf: damaged"] });
    tracker.setPaused(true);
    expect(tracker.snapshot().stage).toBe("paused");
    tracker.setPaused(false);
    tracker.finish();
    expect(tracker.snapshot().stage).toBe("ready");
  });

  it("runs reading and understanding as two phases; model start never enters the ETA", () => {
    const tracker = new FolderIndexProgressTracker(
      () => undefined,
      () => 0
    );
    tracker.beginScan();
    tracker.endScan(4, { embeddings: true });
    for (const name of ["a.md", "b.md"]) {
      tracker.fileDone(name, { status: "indexed", extractMs: 100, chunks: 5, chars: 1_000 });
    }
    tracker.fileDone("c.pptx", {
      status: "indexed",
      extractMs: 100,
      chunks: 5,
      chars: 1_000,
      limitation: "1 embedded object was not opened"
    });
    // Reading is measured, understanding is not yet: no guess.
    expect(tracker.snapshot().etaSeconds).toBeNull();
    const early = new FolderIndexProgressTracker(
      () => undefined,
      () => 0
    );
    early.beginScan();
    early.endScan(1, { embeddings: true });
    early.fileDone("only.md", { status: "indexed", extractMs: 100, chunks: 5, chars: 1_000 });
    early.extractionDone();
    // Everything read, nothing understood yet: still unmeasured, never "0 s left".
    expect(early.snapshot().etaSeconds).toBeNull();
    expect(tracker.snapshot().searchableFiles).toBe(3);
    expect(tracker.snapshot().stages.embedding).toEqual({ done: 0, total: 15 });
    expect(tracker.snapshot().partial).toEqual({
      count: 1,
      first: ["c.pptx: 1 embedded object was not opened"]
    });

    tracker.embeddingModelReady(30_000);
    for (let i = 0; i < 3; i++) {
      tracker.embeddingBatchDone({
        chunks: 2,
        chars: 200,
        ms: 1_000,
        remainingChunks: 9 - 2 * i,
        remainingChars: 2_600 - 200 * i
      });
    }
    const p = tracker.snapshot();
    expect(p.durationsMs.modelLoad).toBe(30_000);
    expect(p.durationsMs.embedding).toBe(3_000);
    // 2 200 queued chars + one unread file × 1 000 chars, at 0.2 chars/ms.
    expect(p.etaSeconds).toBe(16);
    expect(p.stage).toBe("extracting");

    tracker.fileDone("d.md", { status: "indexed", extractMs: 100, chunks: 5, chars: 1_000 });
    tracker.extractionDone();
    expect(tracker.snapshot().stage).toBe("embedding");
    tracker.setPaused(true);
    tracker.setPaused(false);
    expect(tracker.snapshot().stage).toBe("embedding");
    tracker.finish();
    expect(tracker.snapshot().stage).toBe("ready");
  });
});
