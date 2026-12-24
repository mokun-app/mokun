import { readdir, realpath, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { runWithToolCallSignal } from "../../utils/tool-call-context.js";
import {
  cachedDocumentArtifact,
  clearDocumentArtifactCache,
  configureDocumentArtifactDiskCache,
  keepDocumentsOffDisk,
  peekDocumentArtifact
} from "./artifact-cache.js";
import type { DocumentArtifact, DocumentTable } from "./types.js";

afterEach(() => {
  clearDocumentArtifactCache();
  configureDocumentArtifactDiskCache(null);
  vi.restoreAllMocks();
});

function artifact(text: string): DocumentArtifact {
  return {
    filename: "scan.pdf",
    kind: "pdf",
    units: [],
    text,
    charCount: text.length,
    truncated: false,
    visionCapable: true,
    extractionOutcome: "complete",
    source: { declaredExtension: "pdf", detectedMediaType: "application/pdf", sourceBytes: 8 }
  };
}

describe("document artifact cache", () => {
  it("does not keep an extraction the running tool call cancelled", async () => {
    const file = path.join(await makeTempDir("mokun-artifact-cache-"), "scan.pdf");
    await writeFile(file, "%PDF-1.4");
    const controller = new AbortController();
    // The cancelled call's helpers were stopped: its extractor saw "no text".
    const cancelled = await runWithToolCallSignal(controller.signal, () =>
      cachedDocumentArtifact(file, async () => {
        controller.abort();
        return artifact("");
      })
    );
    expect(cancelled.text).toBe("");
    const next = await cachedDocumentArtifact(file, async () => artifact("OCR text"));
    expect(next.text).toBe("OCR text");
    // An uncancelled extraction is kept.
    const cached = await cachedDocumentArtifact(file, async () => artifact("re-extracted"));
    expect(cached.text).toBe("OCR text");
  });
});

/** A spreadsheet artifact of invented bookings: `rowCount` rows, long enough to need many pieces. */
function bookings(rowCount: number): DocumentArtifact {
  const rows: DocumentTable["rows"] = Array.from({ length: rowCount }, (_, index) => ({
    row: index + 1,
    ref: `A${index + 1}:C${index + 1}`,
    cells: [`2025-03-${(index % 28) + 1}`, `Wartung Standort ${index % 60}`, `${index},50`],
    raw: [null, null, index + 0.5]
  }));
  const table: DocumentTable = {
    range: `A1:C${rowCount}`,
    index: 1,
    columns: ["A", "B", "C"],
    rows
  };
  const text = rows.map((row) => row.cells.join(" ; ")).join("\n");
  return {
    ...artifact(text),
    filename: "buchungen.csv",
    kind: "spreadsheet",
    units: [{ kind: "sheet", index: 1, title: "buchungen.csv", text, tables: [table] }],
    visionCapable: false,
    source: { declaredExtension: "csv", detectedMediaType: "text/csv", sourceBytes: text.length }
  };
}

describe("on-disk tier", () => {
  it("keeps a document inside an incognito chat's folder in memory only", async () => {
    const diskDir = await makeTempDir("mokun-artifact-disk-");
    configureDocumentArtifactDiskCache({ dir: diskDir });
    const root = await realpath(await makeTempDir("mokun-artifact-incognito-"));
    keepDocumentsOffDisk(root);
    const file = path.join(root, "brief.csv");
    await writeFile(file, "a;b");

    await cachedDocumentArtifact(file, async () => artifact("private"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    clearDocumentArtifactCache();

    expect(await readdir(diskDir)).toEqual([]);
    expect(await peekDocumentArtifact(file)).toBeNull();
  });

  it("stores a large artifact in slices and reads it back unchanged", async () => {
    configureDocumentArtifactDiskCache({ dir: await makeTempDir("mokun-artifact-disk-") });
    const file = path.join(await makeTempDir("mokun-artifact-src-"), "buchungen.csv");
    await writeFile(file, "Datum;Text;Betrag");
    const large = bookings(30_000);
    let ticks = 0;
    const ticker = setInterval(() => ticks++, 1);

    await cachedDocumentArtifact(file, async () => large);
    // The write runs on after the call returns; it is complete once the entry reads back.
    clearDocumentArtifactCache();
    const stored = await vi.waitFor(async () => {
      const entry = await peekDocumentArtifact(file);
      expect(entry).not.toBeNull();
      return entry;
    });
    clearInterval(ticker);

    expect(stored).toEqual(large);
    expect(ticks).toBeGreaterThan(2);
  });

  it("leaves no partial entry behind when the artifact cannot be written", async () => {
    configureDocumentArtifactDiskCache({ dir: await makeTempDir("mokun-artifact-disk-") });
    const file = path.join(await makeTempDir("mokun-artifact-src-"), "loop.pdf");
    await writeFile(file, "%PDF-1.4");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const circular: Record<string, unknown> = { ...artifact("text") };
    circular.self = circular;

    await cachedDocumentArtifact(file, async () => circular as unknown as DocumentArtifact);
    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("disk write failed"))
    );

    clearDocumentArtifactCache();
    expect(await peekDocumentArtifact(file)).toBeNull();
  });
});
