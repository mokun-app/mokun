import { writeFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { CooperativeSlice } from "../utils/cooperative-slice.js";
import type { EmbeddingProvider } from "../embeddings/embedding-provider.js";
import {
  boundedFtsQuery,
  searchNameFeedback,
  searchSubstring,
  searchWordFts,
  searchUnspacedWords
} from "./project-knowledge-lexical-lanes.js";
import { searchTrigram } from "./project-knowledge-trigram-lane.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { initializeProjectKnowledgeSchema } from "./project-knowledge-schema.js";
import {
  filterSql,
  toWordFtsQuery,
  wordFtsClause,
  wordFtsMatches,
  type KnowledgeSearchFilter
} from "./project-knowledge-search.js";
import type { ProjectKnowledgeSearchResult } from "./project-knowledge-types.js";

const PROJECT_A = path.resolve("/fixture/projekt-a");
const PROJECT_B = path.resolve("/fixture/projekt-b");

interface SeedChunk {
  id: number;
  path: string;
  title: string;
  text: string;
  kind?: "chunk" | "card";
  indexedAt?: number;
}

function openIndex(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  initializeProjectKnowledgeSchema(db);
  return db;
}

function seed(db: DatabaseSync, chunks: readonly SeedChunk[]): void {
  const files = new Set<string>();
  for (const chunk of chunks) {
    const fileId = `file:${chunk.path}`;
    if (!files.has(fileId)) {
      files.add(fileId);
      db.prepare(
        `INSERT INTO project_knowledge_files (id, path, label, source_kind, size_bytes, mtime_ms, content_hash, indexed_at, error)
         VALUES (?, ?, ?, 'document', 1, 1, 'h', 1, NULL)`
      ).run(fileId, chunk.path, path.basename(chunk.path));
    }
    db.prepare(
      `INSERT INTO project_knowledge_chunks (id, file_id, path, title, chunk_index, text, token_estimate, indexed_at, kind)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      chunk.id,
      fileId,
      chunk.path,
      chunk.title,
      chunk.id,
      chunk.text,
      chunk.indexedAt ?? chunk.id,
      chunk.kind ?? "chunk"
    );
    db.prepare(
      "INSERT INTO project_knowledge_fts (rowid, path, title, text) VALUES (?, ?, ?, ?)"
    ).run(chunk.id, chunk.path, chunk.title, chunk.text);
    db.prepare("INSERT INTO project_knowledge_trigram (rowid, title, text) VALUES (?, ?, ?)").run(
      chunk.id,
      chunk.title,
      chunk.text
    );
  }
}

/** Two projects: "bericht" on every chunk, "quartalsplan" on a few, "freigabe" on some. */
function corpus(count = 60): SeedChunk[] {
  return Array.from({ length: count }, (_, i) => {
    const id = i + 1;
    const project = i % 3 === 0 ? PROJECT_B : PROJECT_A;
    const parts = [`Bericht Nummer ${id} zur Lage im Rechenzentrum.`];
    if (i % 20 === 0) parts.push("Der Quartalsplan wurde angepasst. ".repeat(1 + (i % 3)));
    if (i % 7 === 0) parts.push(`Freigabe durch die Leitung, Freigabe Nr ${id}.`);
    if (i % 11 === 0) parts.push("Wartungsvertrag Serverraum Lizenzkosten.");
    return {
      id,
      path: path.join(project, `datei-${Math.floor(i / 4)}.md`),
      title: `Abschnitt ${id}`,
      text: parts.join(" "),
      kind: i % 10 === 9 ? ("card" as const) : ("chunk" as const)
    };
  });
}

const key = (hits: readonly ProjectKnowledgeSearchResult[]) =>
  hits.map((hit) => `${hit.path}#${hit.chunkIndex}`);

/** The statement the word lane used before it ranked first: every match joined, then sorted. */
function joinedWordFts(
  db: DatabaseSync,
  query: string,
  limit: number,
  filter: KnowledgeSearchFilter
): string[] {
  const where = filterSql(filter, "c");
  const rows = db
    .prepare(
      `SELECT c.path, c.chunk_index FROM project_knowledge_fts f
       JOIN project_knowledge_chunks c ON c.id = f.rowid
       WHERE project_knowledge_fts MATCH ? AND ${where.sql}
       ORDER BY bm25(project_knowledge_fts) ASC LIMIT ?`
    )
    .all(toWordFtsQuery(query), ...where.params, limit) as Array<{
    path: string;
    chunk_index: number;
  }>;
  return rows.map((row) => `${row.path}#${row.chunk_index}`);
}

const FILTERS: Record<string, KnowledgeSearchFilter> = {
  chunks: { level: "chunks" },
  files: { level: "files" },
  folder: { level: "chunks", pathPrefixes: [PROJECT_B] },
  oneFile: { level: "chunks", pathPrefixes: [path.join(PROJECT_A, "datei-1.md")] }
};

describe("word FTS lane", () => {
  it.each(Object.entries(FILTERS))(
    "returns what the joined query returned, filter %s",
    async (_name, filter) => {
      const db = openIndex();
      seed(db, corpus());
      for (const query of [
        "quartalsplan",
        "freigabe leitung",
        "Wartungsvertrag Lizenzkosten",
        "bericht nummer 14",
        "rechenzentrum quartalsplan freigabe"
      ]) {
        for (const limit of [3, 20]) {
          expect(key(await searchWordFts(db, query, limit, filter))).toEqual(
            joinedWordFts(db, query, limit, filter)
          );
        }
      }
    }
  );

  it("finds nothing for an unknown word and no longer scans for a substring itself", async () => {
    const db = openIndex();
    seed(db, corpus());
    expect(await searchWordFts(db, "nirgendwo", 5, FILTERS.chunks!)).toEqual([]);
    // "echenzent" is only a part of a word: the substring scan is the index's last resort, not this lane's.
    expect(await searchWordFts(db, "echenzent", 5, FILTERS.chunks!)).toEqual([]);
  });

  it("ranks only the terms whose matches fit the posting budget", async () => {
    const db = openIndex();
    seed(db, corpus(300));
    const options = { postingBudget: 40 };
    // "bericht" is on every chunk; "quartalsplan" on a few — alone, the rare term decides.
    const bounded = await searchWordFts(db, "bericht quartalsplan", 5, FILTERS.chunks!, options);
    expect(bounded.length).toBeGreaterThan(0);
    expect(bounded.every((hit) => hit.text.includes("Quartalsplan"))).toBe(true);
    expect(key(bounded)).toEqual(
      key(await searchWordFts(db, "quartalsplan", 5, FILTERS.chunks!, options))
    );

    // Every term too common: the rarest one is kept, so the lane still answers.
    const common = await searchWordFts(db, "bericht nummer", 5, FILTERS.chunks!, options);
    expect(common.length).toBe(5);
    expect(common.every((hit) => /bericht|nummer/i.test(hit.text))).toBe(true);
    // Within the budget (the default one) nothing is left out.
    expect((await searchWordFts(db, "bericht nummer", 5, FILTERS.chunks!)).length).toBe(5);
  });
});

describe("boundedFtsQuery", () => {
  const shape = { clause: wordFtsClause, matches: wordFtsMatches };

  it("keeps every term of an index that cannot exceed the budget, probing nothing", async () => {
    const db = openIndex();
    seed(db, corpus(30));
    const query = await boundedFtsQuery(
      db,
      ["bericht", "quartalsplan"],
      shape,
      1_000,
      new CooperativeSlice()
    );
    expect(query).toBe(toWordFtsQuery("bericht quartalsplan"));
  });

  it("drops the commonest terms first, in the query's own order, and keeps the rarest one", async () => {
    const db = openIndex();
    seed(db, corpus(300));
    const slice = new CooperativeSlice();
    const terms = ["bericht", "freigabe", "quartalsplan"];
    // quartalsplan 45 chunks (every 20th of 300 = 15 chunks), freigabe 43, bericht 300.
    const wide = await boundedFtsQuery(db, terms, shape, 70, slice);
    expect(wide).toBe(`${wordFtsClause("freigabe")} OR ${wordFtsClause("quartalsplan")}`);
    const narrow = await boundedFtsQuery(db, terms, shape, 20, slice);
    expect(narrow).toBe(wordFtsClause("quartalsplan"));
    // Every term above the budget: the rarest is kept, found under a wider count.
    expect(await boundedFtsQuery(db, terms, shape, 2, slice)).toBe(wordFtsClause("quartalsplan"));
  });

  it("yields between probes when the slice is used up", async () => {
    const db = openIndex();
    seed(db, corpus(300));
    const slice = new CooperativeSlice(0);
    const yielded = vi.spyOn(slice, "yield");
    await boundedFtsQuery(db, ["bericht", "freigabe", "quartalsplan"], shape, 20, slice);
    expect(yielded).toHaveBeenCalledTimes(3);
  });
});

describe("name feedback lane", () => {
  it("adds files that share a word of a hit's file name and never the hits' own files", async () => {
    const db = openIndex();
    seed(db, [
      {
        id: 1,
        path: path.join(PROJECT_A, "Angebot_Datenhafen.md"),
        title: "a",
        text: "Preis netto"
      },
      {
        id: 2,
        path: path.join(PROJECT_A, "Rueckmeldung_Datenhafen.md"),
        title: "b",
        text: "Danke"
      },
      {
        id: 3,
        path: path.join(PROJECT_A, "Notizen.md"),
        title: "c",
        text: "Datenhafen steht im Text"
      }
    ]);
    const first = await searchWordFts(db, "preis", 5, FILTERS.chunks!);
    expect(first.map((hit) => path.basename(hit.path))).toEqual(["Angebot_Datenhafen.md"]);
    const added = await searchNameFeedback(db, first, 5, FILTERS.chunks!);
    expect(added.map((hit) => path.basename(hit.path)).sort()).toEqual([
      "Notizen.md",
      "Rueckmeldung_Datenhafen.md"
    ]);
  });
});

describe("trigram lane", () => {
  it("verifies and ranks the candidates inside the scan budget", () => {
    const db = openIndex();
    seed(db, corpus());
    const filter = FILTERS.chunks!;
    const all = searchTrigram(db, "lizenzkosten", 50, filter);
    expect(all.length).toBeGreaterThan(3);
    expect(all.every((hit) => hit.text.toLowerCase().includes("lizenzkosten"))).toBe(true);

    // The budget counts candidates, not hits: 3 candidates cannot give more than 3 hits.
    expect(
      searchTrigram(db, "lizenzkosten", 50, filter, { scanBudget: 3 }).length
    ).toBeLessThanOrEqual(3);
  });

  it("applies the level and path filters to the candidates", () => {
    const db = openIndex();
    seed(db, corpus());
    const hits = searchTrigram(db, "lizenzkosten", 50, FILTERS.folder!);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.path.startsWith(PROJECT_B))).toBe(true);
    const cards = searchTrigram(db, "bericht", 50, FILTERS.files!);
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.every((hit) => hit.kind === "card")).toBe(true);
  });
});

describe("windowed scans", () => {
  const sparse: SeedChunk[] = [10, 6_000, 13_000, 40_000, 90_000].map((id, i) => ({
    id,
    path: path.join(PROJECT_A, `sparse-${i}.md`),
    title: `Eintrag ${i}`,
    text: i % 2 === 0 ? `Ordner mit dem Kennzeichen xq${i}` : "Ohne das gesuchte Wort",
    indexedAt: 1_000 + i
  }));

  it("finds substrings in every window of a sparse id space, newest first", async () => {
    const db = openIndex();
    seed(db, sparse);
    const hits = await searchSubstring(db, "kennzeichen", 10, FILTERS.chunks!);
    expect(hits.map((hit) => hit.chunkIndex)).toEqual([90_000, 13_000, 10]);
    expect(hits.map((hit) => hit.score)).toEqual([1, 1 / 2, 1 / 3]);
    expect(
      (await searchSubstring(db, "kennzeichen", 2, FILTERS.chunks!)).map((hit) => hit.chunkIndex)
    ).toEqual([90_000, 13_000]);
  });

  it("yields between windows", async () => {
    const db = openIndex();
    seed(db, sparse);
    const slice = new CooperativeSlice(0);
    const yielded = vi.spyOn(slice, "yield");
    await searchSubstring(db, "kennzeichen", 10, FILTERS.chunks!, { slice });
    expect(yielded.mock.calls.length).toBeGreaterThan(1);
  });

  it("collects the unspaced lane's candidates across windows", async () => {
    const db = openIndex();
    seed(
      db,
      [10, 6_000, 13_000, 40_000].map((id, i) => ({
        id,
        path: path.join(PROJECT_A, `unspaced-${i}.md`),
        title: "設計",
        text: "認証フローの設計書"
      }))
    );
    const hits = await searchUnspacedWords(db, "認証", 1, FILTERS.chunks!);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.chunkIndex).toBe(10);
  });
});

describe("the index runs the substring scan only when every other lane is empty", () => {
  const provider: EmbeddingProvider = {
    id: "lanes-test",
    dimensions: 2,
    isReady: () => true,
    warmup: async () => {},
    embed: async (texts) => texts.map((text) => [text.length, 1])
  };
  const opened: ProjectKnowledgeIndex[] = [];
  afterEach(async () => {
    while (opened.length) await opened.pop()!.close();
  });

  async function indexOf(files: Record<string, string>): Promise<ProjectKnowledgeIndex> {
    const root = await makeTempDir("mokun-lanes-");
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, name), text);
    const index = new ProjectKnowledgeIndex({
      workspaceRoot: await makeTempDir("mokun-lanes-ws-"),
      embeddingProvider: provider,
      embeddingsEnabled: false
    });
    opened.push(index);
    await index.sync([{ path: root, kind: "document" }]);
    return index;
  }

  it("finds a fragment no other lane can find, and leaves it out once another lane found something", async () => {
    const index = await indexOf({
      "fragment.md": "Posten q9x aus dem Lagerbestand.\n",
      "exakt.md": "Posten q9 aus dem Lagerbestand.\n"
    });
    const withBoth = await index.search("q9", 10, { rerank: false });
    expect(withBoth.map((hit) => path.basename(hit.path))).toEqual(["exakt.md"]);

    const onlyFragment = await indexOf({ "fragment.md": "Posten q9x aus dem Lagerbestand.\n" });
    const found = await onlyFragment.search("q9", 10, { rerank: false });
    expect(found.map((hit) => path.basename(hit.path))).toEqual(["fragment.md"]);
  });

  it("searchFts keeps its substring fallback for diagnostics", async () => {
    const index = await indexOf({ "fragment.md": "Posten q9x aus dem Lagerbestand.\n" });
    expect((await index.searchFts("q9", 5)).map((hit) => path.basename(hit.path))).toEqual([
      "fragment.md"
    ]);
  });
});
