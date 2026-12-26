/**
 * One behavior suite for every way of holding the index: the class on the
 * caller's thread (`direct`), the worker protocol on the caller's thread
 * (`loopback`, every message structured-cloned) and a built worker thread
 * (`worker`, after `tsc -b`). A difference between legs is a protocol bug.
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { initializeProjectKnowledgeSchema } from "./project-knowledge-schema.js";
import { KnowledgeIndexClient } from "./project-knowledge-index-client.js";
import type { KnowledgeIndex } from "./project-knowledge-index-types.js";
import { loopbackTransport } from "./project-knowledge-loopback.js";
import { FolderIndexProgressTracker } from "./project-knowledge-progress.js";
import { type FolderIndexProgressSink } from "./project-knowledge-progress-types.js";
import { writeV4Index } from "./project-knowledge-v4-fixture.js";
import { KnowledgeWorkerHost, knowledgeWorkerAvailable } from "./project-knowledge-worker-host.js";
import type {
  ProjectKnowledgeIndexOptions,
  ProjectKnowledgeSource
} from "./project-knowledge-types.js";

const BUILT_WORKER = new URL(
  "../../dist/project-knowledge/project-knowledge-worker.js",
  import.meta.url
);

type OpenIndex = (options: ProjectKnowledgeIndexOptions) => KnowledgeIndex;

const legs: Array<{ name: string; open: OpenIndex; enabled: boolean }> = [
  { name: "direct", open: (options) => new ProjectKnowledgeIndex(options), enabled: true },
  {
    name: "loopback",
    open: (options) => new KnowledgeIndexClient(options, (hooks) => loopbackTransport(hooks)),
    enabled: true
  },
  {
    name: "worker",
    open: (options) =>
      new KnowledgeIndexClient(
        options,
        (hooks) => new KnowledgeWorkerHost(hooks, { entry: BUILT_WORKER })
      ),
    enabled: knowledgeWorkerAvailable(BUILT_WORKER)
  }
];

/** Vectors of length 2 and a log of every call, so a test sees which thread's model was used. */
function recordingProvider(options: { failQueries?: boolean } = {}) {
  const calls: Array<{ kind: string; texts: number }> = [];
  let warmups = 0;
  const provider: EmbeddingProvider = {
    id: "contract-test",
    dimensions: 2,
    isReady: () => true,
    warmup: async () => void (warmups += 1),
    embed: async (texts, kind = "document") => {
      calls.push({ kind, texts: texts.length });
      if (kind === "query" && options.failQueries) throw new Error("model unavailable");
      return texts.map((text) => [text.length, 1]);
    }
  };
  return { provider, calls, warmups: () => warmups };
}

async function folder(files: Record<string, string>): Promise<string> {
  const root = await makeTempDir("mokun-contract-folder-");
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  return root;
}

const NOTES = {
  "Wartung.md": "Wartung Serverraum, 2.400 EUR im Jahr.\n",
  "Kostenstelle.md": "Kostenstelle 4711 gilt für den Serverraum.\n",
  "Urlaub/Plan.md": "Urlaubsplanung Sommer: Dienstplan wird im Mai verteilt.\n"
};

const opened: KnowledgeIndex[] = [];
afterEach(async () => {
  while (opened.length) await opened.pop()!.close();
});

/** A sink that notes the order of every call. */
function noteSink(): { sink: FolderIndexProgressSink; calls: string[]; labels: string[] } {
  const calls: string[] = [];
  const labels: string[] = [];
  const note = (method: string) => () => void calls.push(method);
  const sink: FolderIndexProgressSink = {
    beginScan: note("beginScan"),
    endScan: note("endScan"),
    fileStarted: note("fileStarted"),
    fileDone: (label) => {
      calls.push("fileDone");
      labels.push(label);
    },
    setBudget: note("setBudget"),
    extractionDone: note("extractionDone"),
    embeddingModelReady: note("embeddingModelReady"),
    embeddingBatchDone: note("embeddingBatchDone"),
    finish: note("finish")
  };
  return { sink, calls, labels };
}

describe.each(legs)("knowledge index contract ($name)", ({ name, open, enabled }) => {
  const it$ = it.skipIf(!enabled);

  async function openIndex(
    extra: Partial<ProjectKnowledgeIndexOptions> = {}
  ): Promise<KnowledgeIndex> {
    const index = open({
      workspaceRoot: await makeTempDir(`mokun-contract-${name}-ws-`),
      embeddingsEnabled: false,
      ...extra
    });
    opened.push(index);
    return index;
  }

  it$("finds what a sync wrote, and what a targeted sync wrote after it", async () => {
    const root = await folder(NOTES);
    const sources: ProjectKnowledgeSource[] = [{ path: root, kind: "read-only" }];
    const index = await openIndex();

    const status = await index.sync(sources);
    expect(status.fileCount).toBe(3);
    const hits = await index.search("Kostenstelle Serverraum", 5, { pathPrefixes: [root] });
    expect(hits[0]?.path).toBe(path.join(root, "Kostenstelle.md"));

    writeFileSync(path.join(root, "Neu.md"), "Brandschutzbegehung am 12. Juni.\n");
    await index.syncPaths([path.join(root, "Neu.md")], sources);
    expect((await index.search("Brandschutzbegehung", 5))[0]?.path).toBe(path.join(root, "Neu.md"));
    expect((await index.status()).fileCount).toBe(4);
  });

  it$("answers the read-only calls", async () => {
    const root = await folder(NOTES);
    const sources: ProjectKnowledgeSource[] = [{ path: root, label: "Ablage", kind: "read-only" }];
    const index = await openIndex();
    await index.sync(sources);

    expect(await index.countFilesUnder(path.join(root, "Urlaub"))).toBe(1);
    const breakdown = await index.sourceStatus(sources);
    expect(breakdown.sources[0]).toMatchObject({ label: "Ablage", fileCount: 3 });
    expect((await index.storage()).storageBytes).toBeGreaterThan(0);
    expect((await index.searchFts("Dienstplan", 3))[0]?.path).toBe(
      path.join(root, "Urlaub", "Plan.md")
    );
    expect(await index.pruneOutside([path.join(root, "Urlaub")])).toMatchObject({ files: 2 });
    expect((await index.status()).fileCount).toBe(1);
    await index.vectorsDrained();
  });

  it$("reports progress in pass order, ending in a finish", async () => {
    const root = await folder(NOTES);
    const { provider } = recordingProvider();
    const index = await openIndex({ embeddingProvider: provider, embeddingsEnabled: true });
    const { sink, calls } = noteSink();
    const tracker = new FolderIndexProgressTracker(() => undefined);

    await index.sync([{ path: root, kind: "read-only" }], { progress: sink });
    await index.sync([{ path: root, kind: "read-only" }], { progress: tracker });

    expect(calls[0]).toBe("beginScan");
    expect(calls.at(-1)).toBe("finish");
    expect(calls.filter((call) => call === "fileDone")).toHaveLength(3);
    expect(calls.indexOf("endScan")).toBeLessThan(calls.indexOf("fileDone"));
    expect(calls.indexOf("extractionDone")).toBeLessThan(calls.indexOf("finish"));
    expect(calls).toContain("embeddingBatchDone");
    // The tracker replays to the same end state a direct run reaches.
    expect(tracker.snapshot()).toMatchObject({
      stage: "ready",
      totalFiles: 3,
      stages: { extracting: { done: 3, total: 3 } }
    });
  });

  it$("keeps reporting to the tracker after a sync that did not wait for the vectors", async () => {
    const root = await folder(NOTES);
    const { provider } = recordingProvider();
    const index = await openIndex({ embeddingProvider: provider, embeddingsEnabled: true });
    const tracker = new FolderIndexProgressTracker(() => undefined);

    await index.sync([{ path: root, kind: "read-only" }], {
      progress: tracker,
      waitForVectors: false
    });
    await index.vectorsDrained();

    await expect.poll(() => tracker.snapshot().stage).toBe("ready");
    expect(tracker.snapshot().stages.embedding.done).toBeGreaterThan(0);
  });

  it$("holds a pass while the control says wait, and indexes the priority file first", async () => {
    const root = await folder(NOTES);
    const index = await openIndex();
    const { sink, calls, labels } = noteSink();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const priority = new Set([path.join(root, "Urlaub", "Plan.md")]);
    let waits = 0;

    const pass = index.sync([{ path: root, kind: "read-only" }], {
      progress: sink,
      control: {
        waitIfPaused: async () => {
          if (waits++ === 0) await held;
          return priority;
        }
      }
    });
    await expect.poll(() => calls.includes("endScan")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).not.toContain("fileDone");
    expect((await index.status()).fileCount).toBe(0);

    release();
    await pass;
    expect(labels[0]).toMatch(/Plan\.md$/);
    expect((await index.status()).fileCount).toBe(3);
  });

  it$("stops a pass whose signal aborts", async () => {
    const root = await folder(NOTES);
    const index = await openIndex();
    const controller = new AbortController();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => (entered = resolve));

    const pass = index.sync([{ path: root, kind: "read-only" }], {
      signal: controller.signal,
      control: {
        waitIfPaused: async () => {
          entered();
          await held;
          return new Set<string>();
        }
      }
    });
    await waiting;
    controller.abort();
    release();

    await expect(pass).rejects.toThrow();
    expect((await index.status()).fileCount).toBe(0);
  });

  it$("keeps the pause across a clear and drops everything else", async () => {
    const root = await folder(NOTES);
    const index = await openIndex();
    await index.sync([{ path: root, kind: "read-only" }]);
    await index.setPaused(true);

    await index.clear();

    expect(await index.isPaused()).toBe(true);
    expect((await index.status()).fileCount).toBe(0);
    expect(await index.search("Serverraum")).toEqual([]);
  });

  it$("embeds documents and queries with the one provider on the caller's side", async () => {
    const root = await folder(NOTES);
    const { provider, calls, warmups } = recordingProvider();
    const index = await openIndex({ embeddingProvider: provider, embeddingsEnabled: true });

    await index.sync([{ path: root, kind: "read-only" }]);
    await index.search("Serverraum");

    expect(warmups()).toBe(1);
    expect(
      calls.filter((call) => call.kind === "document").reduce((n, c) => n + c.texts, 0)
    ).toBeGreaterThan(0);
    expect(calls.filter((call) => call.kind === "query")).toEqual([{ kind: "query", texts: 1 }]);
    expect((await index.storage()).embeddedChunkCount).toBeGreaterThan(0);
    expect(index.isEmbeddingsEnabled()).toBe(true);
  });

  it$("falls back to the lexical lanes when the query cannot be embedded", async () => {
    const root = await folder(NOTES);
    const { provider } = recordingProvider({ failQueries: true });
    const index = await openIndex({ embeddingProvider: provider, embeddingsEnabled: true });
    await index.sync([{ path: root, kind: "read-only" }]);

    const hits = await index.search("Kostenstelle");

    expect(hits[0]?.path).toBe(path.join(root, "Kostenstelle.md"));
  });

  it$("applies a configure that precedes a sync to that sync", async () => {
    const root = await folder(NOTES);
    const { provider, calls } = recordingProvider();
    const index = await openIndex({ embeddingProvider: provider, embeddingsEnabled: true });

    index.configure({ embeddingsEnabled: false });
    expect(index.isEmbeddingsEnabled()).toBe(false);
    await index.sync([{ path: root, kind: "read-only" }]);

    expect(calls).toEqual([]);
    expect((await index.storage()).embeddedChunkCount).toBe(0);
  });

  it$("rebuilds an index of an older schema from the sources and keeps the pause", async () => {
    const root = await folder(NOTES);
    const workspaceRoot = await makeTempDir(`mokun-contract-${name}-v4-`);
    const dbPath = path.join(workspaceRoot, ".mokun", "project-knowledge.db");
    mkdirSync(path.dirname(dbPath), { recursive: true });
    writeV4Index(dbPath, workspaceRoot, [
      { path: path.join(root, "Alt.md"), chunks: [{ title: "Alt", text: "Alter Bestand." }] }
    ]);
    const old = new DatabaseSync(dbPath);
    old.exec("INSERT INTO project_knowledge_meta VALUES ('indexing_paused', '1')");
    old.close();
    const index = await openIndex({ workspaceRoot, dbPath, embeddingsEnabled: false });

    expect((await index.status()).fileCount).toBe(0);
    expect(await index.isPaused()).toBe(true);
    const status = await index.sync([{ path: root, kind: "read-only" }]);

    expect(status.fileCount).toBe(3);
    expect((await index.search("Alter Bestand", 3)).map((hit) => hit.path)).not.toContain(
      path.join(root, "Alt.md")
    );
    expect((await index.search("Serverraum", 3)).length).toBeGreaterThan(0);
  });

  it$("leaves an index of a newer schema as it is and reads it", async () => {
    const workspaceRoot = await makeTempDir(`mokun-contract-${name}-newer-`);
    const dbPath = path.join(workspaceRoot, ".mokun", "project-knowledge.db");
    mkdirSync(path.dirname(dbPath), { recursive: true });
    const future = new DatabaseSync(dbPath);
    initializeProjectKnowledgeSchema(future);
    for (const name of ["a", "b", "c"]) {
      future.exec(
        `INSERT INTO project_knowledge_files VALUES ('${name}', '/${name}.md', '${name}', 'document', 1, 1, 'h', 1, NULL)`
      );
    }
    future.exec(
      "INSERT INTO project_knowledge_chunks (file_id, path, title, chunk_index, text, token_estimate, indexed_at) VALUES ('a', '/a.md', 't', 0, 'x', 1, 1)"
    );
    future.exec("PRAGMA user_version = 99");
    future.close();

    const index = await openIndex({ workspaceRoot, dbPath, embeddingsEnabled: false });

    expect((await index.status()).fileCount).toBe(3);
    const after = new DatabaseSync(dbPath, { readOnly: true });
    expect(after.prepare("SELECT COUNT(*) AS n FROM project_knowledge_files").get()).toEqual({
      n: 3
    });
    after.close();
  });

  it$("sets a damaged index file aside and rebuilds it from the sources", async () => {
    const root = await folder(NOTES);
    const workspaceRoot = await makeTempDir(`mokun-contract-${name}-damaged-`);
    const dbPath = path.join(workspaceRoot, ".mokun", "project-knowledge.db");
    mkdirSync(path.dirname(dbPath), { recursive: true });
    writeFileSync(dbPath, Buffer.alloc(8192, 7));
    const index = await openIndex({ workspaceRoot, dbPath, embeddingsEnabled: false });

    const status = await index.sync([{ path: root, kind: "read-only" }]);

    expect(status.fileCount).toBe(3);
    expect(readdirSync(path.dirname(dbPath)).some((file) => file.includes(".corrupt-"))).toBe(true);
    expect((await index.search("Serverraum", 3)).length).toBeGreaterThan(0);
  });
});
