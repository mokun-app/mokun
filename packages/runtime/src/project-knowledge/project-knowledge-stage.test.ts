// No folder index stage is left open: a pass that throws ends its progress, and vectors
// computed after the end do not reopen it.
import { writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { FolderIndexProgressTracker } from "./project-knowledge-progress.js";

const opened: ProjectKnowledgeIndex[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

const batch = { chunks: 1, chars: 10, ms: 1, remainingChunks: 4, remainingChars: 40 };

describe("folder index stage", () => {
  it("ends in error when the pass throws after files were read", async () => {
    const folder = await makeTempDir("mokun-stage-");
    for (const name of ["a.md", "b.md"]) writeFileSync(path.join(folder, name), "Beleg 12.\n");
    const index = new ProjectKnowledgeIndex({
      workspaceRoot: await makeTempDir("mokun-stage-ws-"),
      embeddingsEnabled: false
    });
    opened.push(index);
    const tracker = new FolderIndexProgressTracker(() => {});
    let waits = 0;

    await expect(
      index.sync([{ path: folder, kind: "read-only" }], {
        progress: tracker,
        control: {
          waitIfPaused: async () => {
            if (++waits > 1) throw new Error("disk went away");
            return new Set<string>();
          }
        }
      })
    ).rejects.toThrow("disk went away");

    await vi.waitFor(() => expect(tracker.snapshot().stage).toBe("error"));
  });

  it("stays ended when a later batch or a resume finds vectors left", () => {
    const tracker = new FolderIndexProgressTracker(() => {});
    tracker.beginScan();
    tracker.endScan(1, { embeddings: true });
    tracker.fileDone("a.md", { status: "indexed", chunks: 5 });
    tracker.extractionDone();
    tracker.embeddingBatchDone(batch);
    expect(tracker.snapshot().stage).toBe("embedding");
    tracker.finish();

    tracker.embeddingBatchDone(batch);
    expect(tracker.snapshot().stage).toBe("ready");
    tracker.setPaused(true);
    tracker.setPaused(false);
    expect(tracker.snapshot().stage).toBe("ready");

    tracker.beginScan();
    tracker.endScan(1, { embeddings: true });
    tracker.extractionDone();
    tracker.embeddingBatchDone(batch);
    expect(tracker.snapshot().stage).toBe("embedding");
  });
});
