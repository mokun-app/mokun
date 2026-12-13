import path from "node:path";
import { describe, expect, it } from "vitest";
import type { KnowledgeIndex } from "@mokun/runtime";

import { scopedKnowledgeIndex } from "./scoped-knowledge-index.js";

const ROOT = path.resolve("/tmp/mokun-scoped-fixture/project-a");
const SOURCES = [{ path: ROOT, kind: "document" as const }];

/** One call per member; a member added to `KnowledgeIndex` fails to compile until it is listed here. */
const CALLS: Record<keyof KnowledgeIndex, (index: KnowledgeIndex) => unknown> = {
  whenReady: (index) => index.whenReady(),
  configure: (index) => index.configure({ embeddingsEnabled: true }),
  isEmbeddingsEnabled: (index) => index.isEmbeddingsEnabled(),
  close: (index) => index.close(),
  status: (index) => index.status(),
  storage: (index) => index.storage(),
  countFilesUnder: (index) => index.countFilesUnder(ROOT),
  isPaused: (index) => index.isPaused(),
  setPaused: (index) => index.setPaused(true),
  clear: (index) => index.clear(),
  sourceStatus: (index) => index.sourceStatus(SOURCES),
  sync: (index) => index.sync(SOURCES, { maxFiles: 3 }),
  syncPaths: (index) =>
    index.syncPaths([path.join(ROOT, "a.md")], SOURCES, { waitForVectors: false }),
  pruneOutside: (index) => index.pruneOutside([ROOT]),
  vectorsDrained: (index) => index.vectorsDrained(),
  search: (index) =>
    index.search("quarterly plans", 4, { pathPrefixes: [path.join(ROOT, "notes")] }),
  searchFts: (index) => index.searchFts("quarterly", 5)
};

const MEMBERS = Object.keys(CALLS) as Array<keyof KnowledgeIndex>;

function recordingIndex(): { index: KnowledgeIndex; received: Array<[string, unknown[]]> } {
  const received: Array<[string, unknown[]]> = [];
  const members = MEMBERS.map((name) => [
    name,
    (...args: unknown[]) => {
      received.push([name, args]);
      return { answeredBy: name };
    }
  ]);
  return { index: Object.fromEntries(members) as unknown as KnowledgeIndex, received };
}

describe("scopedKnowledgeIndex", () => {
  it("forwards every member of the interface to the shared index", async () => {
    const { index, received } = recordingIndex();
    const scoped = scopedKnowledgeIndex(index, () => [ROOT]);

    for (const name of MEMBERS) {
      expect(await CALLS[name](scoped), name).toEqual({ answeredBy: name });
    }

    expect(received.map(([name]) => name)).toEqual(MEMBERS);
    const argsOf = (name: string) => received.find(([member]) => member === name)?.[1];
    expect(argsOf("sync")).toEqual([SOURCES, { maxFiles: 3 }]);
    expect(argsOf("syncPaths")).toEqual([
      [path.join(ROOT, "a.md")],
      SOURCES,
      { waitForVectors: false }
    ]);
    expect(argsOf("search")).toEqual([
      "quarterly plans",
      4,
      { pathPrefixes: [path.join(ROOT, "notes")] }
    ]);
  });

  it("narrows a search to the chat's roots", async () => {
    const { index, received } = recordingIndex();
    const scoped = scopedKnowledgeIndex(index, () => [ROOT]);

    await scoped.search("budget", 3);

    expect(received).toEqual([["search", ["budget", 3, { pathPrefixes: [ROOT] }]]]);
  });

  it("answers nothing, without asking the index, when the scope holds no root the search may use", async () => {
    const { index, received } = recordingIndex();
    const empty = scopedKnowledgeIndex(index, () => []);
    const outside = scopedKnowledgeIndex(index, () => [ROOT]);

    expect(await empty.search("budget", 3)).toEqual([]);
    expect(
      await outside.search("budget", 3, { pathPrefixes: [path.resolve("/tmp/mokun-other")] })
    ).toEqual([]);
    expect(received).toEqual([]);
  });
});
