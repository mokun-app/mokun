/** The pieces of the owner/worker protocol that are pure or small enough to run alone. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { WorkerRpcClient } from "../embeddings/worker-rpc-client.js";
import { WorkerEndpoint } from "../embeddings/worker-rpc-endpoint.js";
import { spawnLoopbackWorker } from "../embeddings/worker-rpc-loopback.js";
import { importSpecifiers, parseSource } from "../../../../scripts/release/source-ast.mjs";
import { KnowledgeIndexClient } from "./project-knowledge-index-client.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { openKnowledgeIndex, resolveKnowledgeHost } from "./open-knowledge-index.js";
import { packVectors, unpackVectors, type KnowledgeEvents } from "./project-knowledge-protocol.js";
import { RemoteProgressSink } from "./project-knowledge-remote-ports.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

describe("vectors across the boundary", () => {
  it("keep their rows, including the ones the model returned nothing for", () => {
    const rows = [[0.5, -1.25, 3], [], [7]];

    const packed = packVectors(rows);

    expect(packed.lengths).toEqual([3, 0, 1]);
    expect(packed.data).toBeInstanceOf(Float32Array);
    expect(unpackVectors(structuredClone(packed))).toEqual(rows);
  });
});

describe("resolveKnowledgeHost", () => {
  it("runs in a worker by default where the entry is built, else in-process", () => {
    expect(resolveKnowledgeHost(undefined, true)).toEqual({ kind: "worker", reason: "default" });
    expect(resolveKnowledgeHost("", true)).toMatchObject({ kind: "worker" });
    expect(resolveKnowledgeHost(undefined, false)).toMatchObject({
      kind: "direct",
      reason: expect.stringContaining("not built")
    });
    expect(resolveKnowledgeHost("direct", true)).toEqual({
      kind: "direct",
      reason: "MOKUN_KNOWLEDGE_HOST"
    });
    expect(resolveKnowledgeHost("loopback", false)).toEqual({
      kind: "loopback",
      reason: "MOKUN_KNOWLEDGE_HOST"
    });
    expect(resolveKnowledgeHost("worker", true).kind).toBe("worker");
  });

  it("says why it did not take the host that was asked for", () => {
    expect(resolveKnowledgeHost("worker", false)).toEqual({
      kind: "loopback",
      reason: "worker entry not built in this runtime"
    });
    expect(resolveKnowledgeHost("threads", true)).toMatchObject({
      kind: "direct",
      reason: expect.stringContaining("threads")
    });
  });
});

describe("openKnowledgeIndex", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("builds the holder MOKUN_KNOWLEDGE_HOST names, and logs it", async () => {
    const log = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const opened = [];
    for (const [host, type] of [
      [undefined, ProjectKnowledgeIndex],
      ["loopback", KnowledgeIndexClient],
      ["worker", KnowledgeIndexClient]
    ] as const) {
      vi.stubEnv("MOKUN_KNOWLEDGE_HOST", host ?? "");
      const index = openKnowledgeIndex({ workspaceRoot: await makeTempDir("mokun-open-ws-") });
      opened.push(index);
      expect(index).toBeInstanceOf(type);
    }
    const lines = log.mock.calls
      .map(([line]) => String(line))
      .filter((l) => l.includes("index host"));
    log.mockRestore();
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("host=direct");
    expect(lines[2]).toContain("host=loopback");
    await Promise.all(opened.map((index) => index.close()));
  });
});

describe("RemoteProgressSink", () => {
  it("sends one event per turn, keeps call order and only the last fileStarted of a batch", async () => {
    const events: KnowledgeEvents["progress"][] = [];
    let sink!: RemoteProgressSink;
    const rpc = new WorkerRpcClient(new URL("file:///unused.js"), "test", {
      spawn: () =>
        spawnLoopbackWorker((port) => {
          const endpoint = new WorkerEndpoint(port);
          sink = new RemoteProgressSink(endpoint, 7);
          endpoint.serve({ run: async () => undefined });
        }),
      onEvent: (event) => events.push(event.data as KnowledgeEvents["progress"])
    });
    rpc.ensureWorker();

    sink.beginScan();
    sink.fileStarted("a.md");
    sink.fileDone("a.md", { status: "indexed", chunks: 2 });
    sink.fileStarted("b.md");
    sink.fileDone("b.md", { status: "unchanged" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    sink.finish();
    sink.flush();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(events.map((batch) => batch.passId)).toEqual([7, 7]);
    expect(events[0]!.calls.map(([method, args]) => [method, args[0]])).toEqual([
      ["beginScan", undefined],
      ["fileDone", "a.md"],
      ["fileStarted", "b.md"],
      ["fileDone", "b.md"]
    ]);
    expect(events[1]!.calls).toEqual([["finish", []]]);
    await rpc.terminate();
  });
});

describe("the owner's side", () => {
  it("imports nothing of the store", () => {
    for (const file of [
      "project-knowledge-index-client.ts",
      "project-knowledge-protocol.ts",
      "project-knowledge-worker-host.ts"
    ]) {
      const specifiers = importSpecifiers(
        parseSource(readFileSync(path.join(HERE, file), "utf8"), file)
      ).map(({ specifier }: { specifier: string }) => specifier);
      const store = specifiers.filter((specifier: string) =>
        /node:sqlite|vector-codec|project-knowledge-(index|sync|embed-backfill|vector-cache)\.js$/.test(
          specifier
        )
      );
      expect(store, file).toEqual([]);
    }
  });
});
