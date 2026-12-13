/**
 * What a pass reads from its caller, never from this thread's module state:
 * the control's priority snapshot, the abort signal, the document cache
 * directory and the media opt-ins all arrive as plain data, so a pass on
 * another thread behaves the same.
 */
import { mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { configureDocumentArtifactDiskCache } from "../tools/document/artifact-cache.js";
import { mokunConfigDir } from "../tools/document/config-dir.js";
import { resetMediaTranscriptionCache } from "../tools/document/media-transcription.js";
import { currentToolCallSignal } from "../tools/tool-call-context.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import type { FolderIndexProgressSink } from "./project-knowledge-progress.js";

const opened: ProjectKnowledgeIndex[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

async function indexOver(documentCacheDir?: string): Promise<ProjectKnowledgeIndex> {
  const index = new ProjectKnowledgeIndex({
    workspaceRoot: await makeTempDir("mokun-sync-pass-ws-"),
    embeddingsEnabled: false,
    ...(documentCacheDir ? { documentCacheDir } : {})
  });
  opened.push(index);
  return index;
}

async function notesFolder(names: string[]): Promise<string> {
  const folder = await makeTempDir("mokun-sync-pass-");
  for (const name of names)
    writeFileSync(path.join(folder, name), `Note ${name}, Kostenstelle 4711.\n`);
  return folder;
}

/** A sink that remembers the order files were started in. */
function startedSink() {
  const started: string[] = [];
  const total: number[] = [];
  const sink: FolderIndexProgressSink = {
    beginScan: () => {},
    endScan: (files) => void total.push(files),
    fileStarted: (label) => void started.push(path.basename(label)),
    fileDone: () => {},
    setBudget: () => {},
    extractionDone: () => {},
    embeddingModelReady: () => {},
    embeddingBatchDone: () => {},
    finish: () => {}
  };
  return { sink, started, total };
}

describe("priority paths of the control", () => {
  it("jump the queue by the snapshot each wait returns", async () => {
    const folder = await notesFolder(["a.md", "b.md", "c.md", "d.md"]);
    const index = await indexOver();
    const { sink, started } = startedSink();
    const snapshots = [new Set([path.join(folder, "c.md")]), new Set([path.join(folder, "b.md")])];

    await index.sync([{ path: folder, kind: "read-only" }], {
      progress: sink,
      control: { waitIfPaused: async () => snapshots.shift() ?? new Set() }
    });

    expect(started).toEqual(["c.md", "b.md", "a.md", "d.md"]);
  });

  it("keep the walk order when the control names none", async () => {
    const folder = await notesFolder(["a.md", "b.md", "c.md"]);
    const index = await indexOver();
    const { sink, started } = startedSink();
    await index.sync([{ path: folder, kind: "read-only" }], {
      progress: sink,
      control: { waitIfPaused: async () => new Set() }
    });
    expect(started).toEqual(["a.md", "b.md", "c.md"]);
  });
});

describe("abort signal", () => {
  it("stops a pass between files and is the ambient tool-call signal while it runs", async () => {
    const folder = await notesFolder(["a.md", "b.md", "c.md"]);
    const index = await indexOver();
    const { sink, started } = startedSink();
    const controller = new AbortController();
    const ambient: Array<AbortSignal | undefined> = [];
    let waits = 0;

    const pass = index.sync([{ path: folder, kind: "read-only" }], {
      progress: sink,
      signal: controller.signal,
      control: {
        waitIfPaused: async () => {
          ambient.push(currentToolCallSignal());
          if (++waits === 2) controller.abort();
          return new Set();
        }
      }
    });

    await expect(pass).rejects.toMatchObject({ name: "AbortError" });
    expect(started).toEqual(["a.md"]);
    expect(ambient.every((signal) => signal === controller.signal)).toBe(true);
    expect((await index.status()).fileCount).toBe(1);
  });

  it("leaves a pass without a signal under whatever ambient signal it started in", async () => {
    const folder = await notesFolder(["a.md"]);
    const index = await indexOver();
    let seen: AbortSignal | undefined;
    await index.sync([{ path: folder, kind: "read-only" }], {
      control: {
        waitIfPaused: async () => {
          seen = currentToolCallSignal();
          return new Set();
        }
      }
    });
    expect(seen).toBeUndefined();
  });
});

describe("document cache directory", () => {
  afterEach(() => configureDocumentArtifactDiskCache(null));

  it("is applied by the index, so extracted documents persist under it", async () => {
    const cacheDir = path.join(await makeTempDir("mokun-doc-cache-"), "document-cache");
    const folder = await notesFolder(["a.md"]);
    const index = await indexOver(cacheDir);

    await index.sync([{ path: folder, kind: "document" }]);

    await vi.waitFor(() => {
      const shards = readdirSync(cacheDir);
      expect(shards.flatMap((shard) => readdirSync(path.join(cacheDir, shard)))).not.toEqual([]);
    });
  });

  it("is not touched by an index opened without one", async () => {
    const cacheDir = path.join(await makeTempDir("mokun-doc-cache-"), "document-cache");
    configureDocumentArtifactDiskCache({ dir: cacheDir });
    const index = await indexOver();
    await index.sync([{ path: await notesFolder(["a.md"]), kind: "document" }]);
    await vi.waitFor(() => expect(readdirSync(cacheDir)).not.toEqual([]));
  });
});

describe("media transcription opt-ins", () => {
  const previousHome = process.env.HOME;
  beforeEach(async () => {
    process.env.HOME = await makeTempDir("mokun-sync-pass-home-");
    resetMediaTranscriptionCache();
  });
  afterEach(() => {
    process.env.HOME = previousHome;
    resetMediaTranscriptionCache();
  });

  it("are read again at the start of every pass, whoever wrote them", async () => {
    const folder = await notesFolder(["a.md"]);
    writeFileSync(path.join(folder, "memo.mp3"), Buffer.alloc(2048));
    const index = await indexOver();
    const sources = [{ path: folder, kind: "read-only" as const }];
    const first = startedSink();
    await index.sync(sources, { progress: first.sink });
    expect(first.total).toEqual([1]);

    // Another thread (the one that owns the settings) opts the folder in.
    mkdirSync(mokunConfigDir(), { recursive: true });
    writeFileSync(
      path.join(mokunConfigDir(), "media-transcription.json"),
      JSON.stringify({ folders: [realpathSync(folder)] })
    );
    const second = startedSink();
    await index.sync(sources, { progress: second.sink });
    expect(second.total).toEqual([2]);

    // ...and withdraws it again.
    writeFileSync(path.join(mokunConfigDir(), "media-transcription.json"), '{"folders":[]}');
    const third = startedSink();
    await index.sync(sources, { progress: third.sink });
    expect(third.total).toEqual([1]);
  });

  it("are read again by a targeted pass too", async () => {
    const folder = await notesFolder(["a.md"]);
    const memo = path.join(folder, "memo.mp3");
    writeFileSync(memo, Buffer.alloc(2048));
    const index = await indexOver();
    const sources = [{ path: folder, kind: "read-only" as const }];
    await index.sync(sources);
    expect(await index.countFilesUnder(folder)).toBe(1);

    mkdirSync(mokunConfigDir(), { recursive: true });
    writeFileSync(
      path.join(mokunConfigDir(), "media-transcription.json"),
      JSON.stringify({ folders: [realpathSync(folder)] })
    );
    await index.syncPaths([memo], sources);
    expect(await index.countFilesUnder(folder)).toBe(2);
  });
});
