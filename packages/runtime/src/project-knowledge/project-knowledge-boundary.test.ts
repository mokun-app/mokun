/**
 * Everything the index exchanges with its callers must be plain data: the
 * index is meant to run on another thread, where a message with a function or
 * a class instance in it fails to clone. Values come from a real pass over an
 * invented folder, plus hand-written ones for shapes a small pass never makes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import type {
  KnowledgeCandidateQuery,
  KnowledgeSyncOptions
} from "./project-knowledge-index-types.js";
import type { FolderIndexProgressSink } from "./project-knowledge-progress-types.js";

const provider: EmbeddingProvider = {
  id: "boundary-test",
  dimensions: 2,
  isReady: () => true,
  warmup: async () => {},
  embed: async (texts) => texts.map((text) => [text.length, 1])
};

/** Every sink call as it would be recorded for replay on the other side. */
function recordingSink(): { sink: FolderIndexProgressSink; calls: Array<[string, unknown[]]> } {
  const calls: Array<[string, unknown[]]> = [];
  const note =
    (method: string) =>
    (...args: unknown[]) =>
      void calls.push([method, args]);
  const sink: FolderIndexProgressSink = {
    beginScan: note("beginScan"),
    endScan: note("endScan"),
    fileStarted: note("fileStarted"),
    fileDone: note("fileDone"),
    setBudget: note("setBudget"),
    extractionDone: note("extractionDone"),
    embeddingModelReady: note("embeddingModelReady"),
    embeddingBatchDone: note("embeddingBatchDone"),
    finish: note("finish")
  };
  return { sink, calls };
}

const cloned = <T>(value: T): T => structuredClone(value);

const opened: ProjectKnowledgeIndex[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

describe("messages across the index boundary", () => {
  it("survive a structured clone unchanged", async () => {
    const folder = await makeTempDir("mokun-boundary-");
    mkdirSync(path.join(folder, "Verträge"));
    writeFileSync(path.join(folder, "Verträge", "wartung.md"), "Wartung Serverraum, 2.400 EUR.\n");
    writeFileSync(path.join(folder, "notiz.md"), "Kostenstelle 4711 gilt für den Serverraum.\n");
    writeFileSync(path.join(folder, "leer.bin"), Buffer.from([0, 1, 2, 3, 0, 0, 255, 254]));
    const index = new ProjectKnowledgeIndex({
      workspaceRoot: await makeTempDir("mokun-boundary-ws-"),
      embeddingProvider: provider,
      embeddingsEnabled: true
    });
    opened.push(index);
    const sources = [
      { path: folder, label: "Ablage", kind: "read-only" as const },
      { path: path.join(folder, "Verträge"), kind: "document" as const }
    ];

    const { sink, calls } = recordingSink();
    const options: KnowledgeSyncOptions = {
      maxFiles: 500,
      maxDepth: 6,
      maxFileBytes: 1_000_000,
      sizeBudget: { total: { warnBytes: 900_000_000, stopBytes: 1_000_000_000 } },
      waitForVectors: true,
      progress: sink
    };
    const { progress: _sink, ...syncRequest } = options;
    const status = await index.sync(sources, options);

    const called = new Set(calls.map(([method]) => method));
    for (const method of ["beginScan", "endScan", "fileStarted", "fileDone", "setBudget"]) {
      expect(called, method).toContain(method);
    }
    expect(called).toContain("embeddingBatchDone");
    expect(called).toContain("finish");
    expect(cloned(calls)).toStrictEqual(calls);
    expect(cloned(syncRequest)).toStrictEqual(syncRequest);
    expect(cloned(sources)).toStrictEqual(sources);

    expect(cloned(status)).toStrictEqual(status);
    const storage = await index.storage();
    expect(cloned(storage)).toStrictEqual(storage);
    const breakdown = await index.sourceStatus(sources);
    expect(cloned(breakdown)).toStrictEqual(breakdown);
    expect(await index.isPaused()).toBe(false);
    expect(cloned(await index.pruneOutside([folder]))).toStrictEqual({ files: 0, chunks: 0 });

    const request: KnowledgeCandidateQuery = {
      query: "Serverraum Kostenstelle",
      limit: 8,
      options: { level: "chunks", pathPrefixes: [folder], folderScoped: true, distinctFiles: true },
      head: 24,
      queryVector: Float32Array.from([0.25, -0.5])
    };
    expect(cloned(request)).toStrictEqual(request);
    expect(cloned({ ...request, queryVector: null })).toStrictEqual({
      ...request,
      queryVector: null
    });
    const hits = await index.searchCandidates(request);
    expect(hits.length).toBeGreaterThan(0);
    expect(cloned(hits)).toStrictEqual(hits);
    expect(cloned(await index.search("Serverraum", 3))).toStrictEqual(
      await index.search("Serverraum", 3)
    );
  });

  it("carry the shapes a small pass never makes: skips, limits, a budget stop, a priority set", () => {
    const calls: Array<[string, unknown[]]> = [
      [
        "endScan",
        [
          120,
          {
            embeddings: true,
            skipped: { cloudOnlyFiles: 3, cloudOnlyBytes: 4_200_000, limitReached: true },
            maxFiles: 100
          }
        ]
      ],
      [
        "fileDone",
        [
          "Ablage/scan.pdf",
          {
            status: "indexed",
            extractMs: 2400,
            ocrPages: 5,
            bytes: 8_400_000,
            chunks: 31,
            chars: 52_000,
            limitation: "pages 40-60 left out",
            generated: false
          }
        ]
      ],
      ["fileDone", ["Ablage/kaputt.docx", { status: "error", error: "zip end not found" }]],
      [
        "setBudget",
        [{ level: "stop", scope: "embeddings", bytes: 2_000_000_000, limitBytes: 1_500_000_000 }]
      ],
      ["setBudget", [null]],
      [
        "embeddingBatchDone",
        [{ chunks: 32, chars: 41_000, ms: 1800, remainingChunks: 900, remainingChars: 1_100_000 }]
      ],
      ["finish", ["vector backfill failed"]]
    ];
    expect(cloned(calls)).toStrictEqual(calls);
    const priority: ReadonlySet<string> = new Set(["/Ablage/notiz.md", "/Ablage/plan.md"]);
    expect(cloned(priority)).toStrictEqual(priority);
  });
});
