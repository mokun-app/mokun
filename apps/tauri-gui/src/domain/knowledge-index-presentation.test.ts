import { describe, expect, it } from "vitest";
import { readFolderIndexProgress } from "./folder-index-presentation.js";
import { INDEXING_WIRE } from "../test/fixtures/folder-index.js";
import { KNOWLEDGE_STATUS_WIRE } from "../test/fixtures/folder-index.js";
import {
  knowledgeIndexActionLabel,
  knowledgeIndexConfirmation,
  presentKnowledgeIndex,
  readKnowledgeIndexClearResult,
  readKnowledgeIndexStatus,
  type KnowledgeIndexStatus
} from "./knowledge-index-presentation.js";

// Swift `KnowledgeIndexPresentationTests`: decode the runtime's
// `getProjectKnowledgeStatus` breakdown and render it as-is — one row per
// folder, failures named per folder.
const now = 1_000_000 * 1000;
const twoDaysAgoMs = now - 2 * 86_400 * 1000;

function status(value: unknown): KnowledgeIndexStatus {
  const decoded = readKnowledgeIndexStatus(value);
  if (!decoded) throw new Error("status did not decode");
  return decoded;
}

function breakdown(): KnowledgeIndexStatus {
  return status({
    available: true,
    enabled: true,
    fileCount: 1393,
    chunkCount: 54633,
    lastIndexedAt: twoDaysAgoMs,
    lastError: "Document content does not match its .docx file type.",
    sources: [
      {
        path: "/Users/me/Kunden",
        label: "Kunden",
        kind: "read-only",
        fileCount: 1392,
        chunkCount: 54630,
        lastIndexedAt: twoDaysAgoMs,
        errorCount: 1,
        errors: [
          {
            path: "/Users/me/Kunden/2024/Angebot.docx",
            error: "Document content does not match its .docx file type."
          }
        ]
      },
      {
        path: "/Users/me/Notizen",
        label: "Notizen",
        kind: "document",
        fileCount: 0,
        chunkCount: 0,
        lastIndexedAt: null,
        errorCount: 0,
        errors: []
      }
    ],
    other: { fileCount: 1, chunkCount: 3, lastIndexedAt: twoDaysAgoMs, errorCount: 0, errors: [] }
  });
}

describe("knowledge index presentation (Swift KnowledgeIndexPresentationTests)", () => {
  it("lists one row per folder and names the files that failed", () => {
    const p = presentKnowledgeIndex(breakdown(), null, { now, home: "/Users/me" });

    expect(p.empty).toBe("none");
    expect(p.rows.map((row) => row.title)).toEqual(["Kunden", "Notizen", "Earlier folders"]);

    const kunden = p.rows[0]!;
    expect(kunden.kindText).toBe("Folder");
    expect(kunden.detail).toBe("~/Kunden");
    expect(kunden.countsText).toBe("1,392 files · 54,630 passages");
    expect(kunden.indexedText).toBe("Indexed 2d ago");
    expect(kunden.state).toEqual({ kind: "issues", count: 1 });
    expect(kunden.errors.map((error) => error.file)).toEqual(["2024/Angebot.docx"]);
    expect(kunden.errors[0]?.path).toBe("/Users/me/Kunden/2024/Angebot.docx");

    expect(p.rows[1]?.kindText).toBe("Project documents");
    expect(p.rows[1]?.state).toEqual({ kind: "notIndexedYet" });
    expect(p.rows[1]?.countsText).toBe("Not indexed yet");

    // Rows no open folder owns stay listed: they are still searchable.
    expect(p.rows[2]?.folderPath).toBeNull();
    expect(p.rows[2]?.countsText).toBe("1 file · 3 passages");
  });

  it("leaves paths whole when the home directory is unknown", () => {
    const p = presentKnowledgeIndex(breakdown(), null, { now, home: "" });
    expect(p.rows[0]?.detail).toBe("/Users/me/Kunden");
  });

  it("tells search-off and nothing-indexed apart", () => {
    const off = status({
      available: false,
      enabled: false,
      fileCount: 0,
      chunkCount: 0,
      lastIndexedAt: null,
      lastError: null,
      sources: [],
      other: null
    });
    expect(presentKnowledgeIndex(off, null, { now }).empty).toBe("searchOff");

    const empty = status({
      available: true,
      enabled: true,
      fileCount: 0,
      chunkCount: 0,
      lastIndexedAt: null,
      lastError: null,
      sources: [],
      other: null
    });
    expect(presentKnowledgeIndex(empty, null, { now }).empty).toBe("nothingIndexed");
  });

  // Older runtimes send no breakdown — the pane shows the empty state, never a crash.
  it("decodes an older runtime without a breakdown", () => {
    const legacy = status({
      available: true,
      enabled: true,
      fileCount: 3,
      chunkCount: 9,
      lastIndexedAt: null,
      lastError: null
    });
    expect(legacy.sources).toEqual([]);
    expect(legacy.other).toBeNull();
    expect(presentKnowledgeIndex(legacy, null, { now }).empty).toBe("nothingIndexed");
    expect(readKnowledgeIndexStatus(null)).toBeNull();
  });

  it("shows one activity line while a pass runs", () => {
    const running = readFolderIndexProgress({
      stage: "extracting",
      stages: {
        scanning: { done: 1200, total: 1200 },
        extracting: { done: 300, total: 1200 },
        ocr: { done: 0, total: 0 },
        embedding: { done: 0, total: 0 }
      },
      currentFile: null,
      searchableFiles: 290,
      totalFiles: 1200,
      etaSeconds: 1265,
      reason: null,
      errors: { count: 0, first: [] },
      startedAt: 1,
      updatedAt: 2
    });
    const p = presentKnowledgeIndex(breakdown(), running, { now });
    expect(p.activity?.title).toBe("Indexing…");
    expect(p.activity?.subtitle).toBe("290 of 1,200 files are already searchable.");
    expect(p.activity?.etaText).toBe("about 21 min left");
    expect(p.activity?.isPaused).toBe(false);
    expect(p.activity?.fraction).toBe(0.25);

    const paused = readFolderIndexProgress({ ...running!, stage: "paused" });
    expect(presentKnowledgeIndex(breakdown(), paused, { now }).activity).toMatchObject({
      title: "Indexing is paused",
      etaText: null,
      isPaused: true
    });

    const ready = readFolderIndexProgress({
      stage: "ready",
      stages: {
        scanning: { done: 1, total: 1 },
        extracting: { done: 1, total: 1 },
        ocr: { done: 0, total: 0 },
        embedding: { done: 1, total: 1 }
      },
      currentFile: null,
      searchableFiles: 1,
      totalFiles: 1,
      etaSeconds: null,
      reason: null,
      errors: { count: 0, first: [] },
      startedAt: 1,
      updatedAt: 2
    });
    expect(presentKnowledgeIndex(breakdown(), ready, { now }).activity).toMatchObject({
      title: "Index ready",
      subtitle: "1 file is searchable.",
      canPause: false,
      showsBar: false
    });
    expect(presentKnowledgeIndex(breakdown(), null, { now }).activity).toBeNull();
  });

  it("keeps showing a persisted pause and the skipped-file notices", () => {
    const pausedStatus = status({ ...KNOWLEDGE_STATUS_WIRE, sources: [], paused: true });
    // No pass to show after a restart: the persisted pause alone is the activity.
    expect(presentKnowledgeIndex(pausedStatus, null, { now }).activity).toMatchObject({
      title: "Indexing is paused",
      subtitle: "Indexing stays paused until you resume it.",
      isPaused: true,
      canPause: true,
      notices: []
    });

    const withSkips = readFolderIndexProgress({
      ...INDEXING_WIRE,
      stage: "ready",
      skipped: { cloudOnlyFiles: 3, cloudOnlyBytes: 9, limitReached: false, maxFiles: 5000 }
    });
    expect(presentKnowledgeIndex(breakdown(), withSkips, { now }).activity?.notices).toEqual([
      "3 files are only in the cloud and are not downloaded."
    ]);
  });

  it("reads the storage, embedding and pause fields, with null/false for an older runtime", () => {
    expect(status(KNOWLEDGE_STATUS_WIRE)).toMatchObject({
      storageBytes: 412_000_000,
      embeddedChunkCount: 4500,
      embeddingsEnabled: true,
      paused: false
    });
    expect(status({ ...KNOWLEDGE_STATUS_WIRE, paused: true }).paused).toBe(true);
    expect(breakdown()).toMatchObject({
      storageBytes: null,
      embeddedChunkCount: null,
      embeddableChunkCount: null,
      embeddingsEnabled: null,
      paused: false
    });
  });

  it("reads the clear result and refuses a failed one", () => {
    expect(
      readKnowledgeIndexClearResult({ success: true, storageBytes: 4096, paused: true })
    ).toEqual({ storageBytes: 4096, paused: true });
    expect(readKnowledgeIndexClearResult({ success: true })).toEqual({
      storageBytes: null,
      paused: false
    });
    expect(readKnowledgeIndexClearResult({ success: false })).toBeNull();
    expect(readKnowledgeIndexClearResult(null)).toBeNull();
  });

  it("summarises the index size and the meaning-search coverage", () => {
    const summary = (overrides: Record<string, unknown>) =>
      presentKnowledgeIndex(status({ ...KNOWLEDGE_STATUS_WIRE, ...overrides }), null, { now })
        .summary;
    expect(summary({})).toEqual(["Index size: 412 MB", "Meaning search: 4,500 of 9,000 passages"]);
    expect(summary({ embeddingsEnabled: false })).toEqual([
      "Index size: 412 MB",
      "Meaning search is off on this Mac"
    ]);
    // An older runtime reports neither: nothing to show.
    expect(presentKnowledgeIndex(breakdown(), null, { now }).summary).toEqual([]);
    expect(summary({ chunkCount: 0, embeddedChunkCount: 0 })).toEqual(["Index size: 412 MB"]);
    // Source code gets no vector: the total is what can be embedded.
    expect(summary({ embeddableChunkCount: 4500 })).toEqual([
      "Index size: 412 MB",
      "Meaning search: 4,500 of 4,500 passages"
    ]);
    expect(summary({ embeddedChunkCount: 0, embeddableChunkCount: 0 })).toEqual([
      "Index size: 412 MB"
    ]);
  });

  it("words the two confirmations, with only the delete destructive", () => {
    expect(knowledgeIndexConfirmation("rebuild")).toMatchObject({
      title: "Rebuild the index?",
      confirmLabel: "Rebuild",
      destructive: false
    });
    expect(knowledgeIndexConfirmation("clear")).toMatchObject({
      title: "Delete the index?",
      confirmLabel: "Delete",
      destructive: true
    });
    expect(knowledgeIndexConfirmation("clear").message).toMatch(/stays paused/);
    expect(knowledgeIndexActionLabel("rebuild")).toBe("Rebuild index");
    expect(knowledgeIndexActionLabel("clear")).toBe("Delete index");
  });
});
