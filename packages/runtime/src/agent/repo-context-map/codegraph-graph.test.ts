import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { CooperativeSlice } from "../../utils/cooperative-slice.js";
import { listCodegraphFilePaths, rankFilesFromCodegraph } from "./codegraph-graph.js";
import {
  readDistinctFilePaths,
  readFileEdgeRows,
  type SqliteDatabase
} from "./codegraph-paged-reads.js";

const EDGE_KINDS = ["calls", "references", "imports", "instantiates", "extends", "implements"];

interface NodeSeed {
  id: string;
  kind: string;
  name: string;
  file: string;
  line: number;
  exported?: boolean;
}

async function createCodegraph(
  nodes: NodeSeed[],
  edges: Array<[source: string, target: string, kind: string]>
): Promise<{ root: string; db: DatabaseSync }> {
  const root = await makeTempDir("mokun-codegraph-graph-");
  await mkdir(join(root, ".codegraph"), { recursive: true });
  const db = new DatabaseSync(join(root, ".codegraph", "codegraph.db"));
  db.exec(`
    CREATE TABLE nodes (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, file_path TEXT NOT NULL,
      start_line INTEGER NOT NULL, is_exported INTEGER DEFAULT 0
    );
    CREATE INDEX idx_nodes_file_path ON nodes(file_path);
    CREATE TABLE edges (
      id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, target TEXT NOT NULL,
      kind TEXT NOT NULL
    );
    CREATE INDEX idx_edges_kind ON edges(kind);
  `);
  db.exec("BEGIN");
  const insertNode = db.prepare("INSERT INTO nodes VALUES (?, ?, ?, ?, ?, ?)");
  for (const n of nodes) {
    insertNode.run(n.id, n.kind, n.name, n.file, n.line, n.exported ? 1 : 0);
  }
  const insertEdge = db.prepare("INSERT INTO edges (source, target, kind) VALUES (?, ?, ?)");
  for (const [source, target, kind] of edges) insertEdge.run(source, target, kind);
  db.exec("COMMIT");
  return { root, db };
}

describe("rankFilesFromCodegraph", () => {
  const nodes: NodeSeed[] = [
    { id: "f1", kind: "file", name: "api.ts", file: "src/api.ts", line: 1 },
    {
      id: "a1",
      kind: "function",
      name: "handleRequest",
      file: "src/api.ts",
      line: 10,
      exported: true
    },
    { id: "a2", kind: "function", name: "parseBody", file: "src/api.ts", line: 30 },
    { id: "a3", kind: "parameter", name: "req", file: "src/api.ts", line: 10 },
    { id: "d1", kind: "class", name: "Database", file: "./src/db.ts", line: 4, exported: true },
    { id: "d2", kind: "method", name: "connect", file: "./src/db.ts", line: 9 },
    { id: "u1", kind: "function", name: "slugify", file: "src\\util.ts", line: 2, exported: true },
    { id: "o1", kind: "function", name: "unused", file: "src/orphan.ts", line: 1 }
  ];
  const edges: Array<[string, string, string]> = [
    ["a1", "d1", "calls"],
    ["a2", "d1", "calls"],
    ["a1", "d2", "references"],
    ["a1", "u1", "imports"],
    ["d2", "u1", "calls"],
    ["a1", "a2", "contains"]
  ];

  it("groups symbols per file, normalizes paths and keeps edge weights", async () => {
    const { root, db } = await createCodegraph(nodes, edges);
    db.close();

    const ranked = await rankFilesFromCodegraph({ workspaceRoot: root, personalization: {} });
    expect(ranked).not.toBeNull();
    const byPath = new Map(ranked!.rankedFiles.map((f) => [f.relPath, f]));

    expect([...byPath.keys()].sort()).toEqual([
      "src/api.ts",
      "src/db.ts",
      "src/orphan.ts",
      "src/util.ts"
    ]);
    const api = byPath.get("src/api.ts")!;
    // Exported symbols weigh double; parameters and file nodes never become symbols.
    expect(api.symbols.map((s) => [s.name, s.line])).toEqual([
      ["handleRequest", 10],
      ["parseBody", 30]
    ]);
    expect(api.symbols[0]!.rank).toBeCloseTo(api.fileRank * 2, 12);
    expect(api.symbols[1]!.rank).toBeCloseTo(api.fileRank, 12);
    expect(byPath.get("src/db.ts")!.symbols.map((s) => s.name)).toEqual(["Database", "connect"]);
    expect(byPath.get("src/util.ts")!.symbols.map((s) => s.name)).toEqual(["slugify"]);
    expect(byPath.get("src/orphan.ts")!.symbols.map((s) => s.name)).toEqual(["unused"]);

    const ranks = ranked!.rankedFiles.map((f) => f.fileRank);
    expect(ranks).toEqual([...ranks].sort((a, b) => b - a));

    const weightsOf = (from: string, to: string): number[] =>
      ranked!.edges
        .filter((e) => e.from === from && e.to === to)
        .map((e) => e.weight)
        .sort((x, y) => x - y);
    // One "references" edge (count 1) and two "calls" edges (count 2, calls weigh 1.5x).
    const toDb = weightsOf("src/api.ts", "src/db.ts");
    expect(toDb).toHaveLength(2);
    expect(toDb[0]).toBe(1);
    expect(toDb[1]).toBeCloseTo(Math.sqrt(2) * 1.5, 12);
    expect(weightsOf("src/api.ts", "src/util.ts")).toEqual([1]);
    expect(weightsOf("src/db.ts", "src/util.ts")).toEqual([1.5]);
    expect(ranked!.edges).toHaveLength(4);
  });

  it("drops symbols of chat files and boosts their outgoing edges", async () => {
    const { root, db } = await createCodegraph(nodes, edges);
    db.close();

    const ranked = await rankFilesFromCodegraph({
      workspaceRoot: root,
      personalization: {},
      chatPaths: new Set(["src/api.ts"])
    });
    const api = ranked!.rankedFiles.find((f) => f.relPath === "src/api.ts")!;
    expect(api.symbols).toEqual([]);
    const toUtil = ranked!.edges.find((e) => e.from === "src/api.ts" && e.to === "src/util.ts");
    expect(toUtil!.weight).toBe(50);
  });

  it("lists distinct normalized file paths", async () => {
    const { root, db } = await createCodegraph(nodes, edges);
    db.close();
    expect((await listCodegraphFilePaths(root)).sort()).toEqual([
      "src/api.ts",
      "src/db.ts",
      "src/orphan.ts",
      "src/util.ts"
    ]);
  });
});

describe("paged codegraph reads", () => {
  // 1300 files of 4 symbols: past one node page (5000) and one path page (1000), and enough
  // random edges for several edge pages (4000) with most file pairs tied at a count of one.
  const FILES = 1300;
  const nodes: NodeSeed[] = [];
  for (let f = 0; f < FILES; f++) {
    for (let n = 0; n < 4; n++) {
      nodes.push({
        id: `n${f}_${n}`,
        kind: "function",
        name: `fn${f}_${n}`,
        file: `pkg${f % 13}/mod${f}.ts`,
        line: n * 5 + 1
      });
    }
  }
  let seed = 7;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const edges: Array<[string, string, string]> = [];
  const allKinds = [...EDGE_KINDS, "contains"];
  for (let e = 0; e < 11_000; e++) {
    edges.push([
      nodes[Math.floor(random() * nodes.length)]!.id,
      nodes[Math.floor(random() * nodes.length)]!.id,
      allKinds[Math.floor(random() * allKinds.length)]!
    ]);
  }
  edges.push(["n1_0", "missing-node", "calls"]);

  it("returns the rows of the file-level GROUP BY query, in its order", async () => {
    const { db } = await createCodegraph(nodes, edges);
    const limit = 700;
    const placeholders = EDGE_KINDS.map(() => "?").join(", ");
    const expected = db
      .prepare(
        `SELECT n1.file_path AS src, n2.file_path AS dst, e.kind AS kind, COUNT(*) AS cnt
         FROM edges e
         JOIN nodes n1 ON e.source = n1.id
         JOIN nodes n2 ON e.target = n2.id
         WHERE e.kind IN (${placeholders})
         GROUP BY n1.file_path, n2.file_path, e.kind
         ORDER BY cnt DESC
         LIMIT ${limit}`
      )
      .all(...EDGE_KINDS);

    const rows = await readFileEdgeRows(
      db as unknown as SqliteDatabase,
      EDGE_KINDS,
      limit,
      new CooperativeSlice()
    );
    db.close();

    expect(rows.some((r) => r.cnt > 1)).toBe(true);
    expect(rows.filter((r) => r.cnt === 1).length).toBeGreaterThan(100);
    expect(rows.map((r) => ({ ...r }))).toEqual(expected.map((r) => ({ ...r })));
  });

  it("reads every distinct file path once, across pages", async () => {
    const { db } = await createCodegraph(nodes, edges);
    const expected = db
      .prepare("SELECT DISTINCT file_path FROM nodes ORDER BY file_path")
      .all()
      .map((r) => (r as { file_path: string }).file_path);
    const paths = await readDistinctFilePaths(
      db as unknown as SqliteDatabase,
      new CooperativeSlice()
    );
    db.close();
    expect(expected).toHaveLength(FILES);
    expect(paths).toEqual(expected);
  });
});
