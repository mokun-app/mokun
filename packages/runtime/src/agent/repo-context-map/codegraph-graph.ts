import { existsSync } from "node:fs";
import path from "node:path";
import { CooperativeSlice } from "../../utils/cooperative-slice.js";
import {
  readDistinctFilePaths,
  readFileEdgeRows,
  type SqliteDatabase
} from "./codegraph-paged-reads.js";
import { computePageRankCooperatively } from "./pagerank.js";
import type { GraphPersonalization, RankedFileEntry, WeightedEdge } from "./types.js";
import { admitIndexedRelPath } from "../../workspace/workspace-scan-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const CODEGRAPH_DB_REL = ".codegraph/codegraph.db";
const CALL_EDGE_KINDS = ["calls", "references", "imports", "instantiates", "extends", "implements"];
/**
 * Most call-graph edge rows read from the CodeGraph database.
 * @provenance cap
 */
const EDGE_ROW_LIMIT = 8000;

export function codegraphDatabasePath(workspaceRoot: string): string {
  return path.join(workspaceRoot, CODEGRAPH_DB_REL);
}

export function isCodegraphDatabaseAvailable(workspaceRoot: string): boolean {
  return existsSync(codegraphDatabasePath(workspaceRoot));
}

async function openCodegraphDatabase(dbPath: string): Promise<SqliteDatabase | null> {
  try {
    const sqlite = await import("node:sqlite");
    return new sqlite.DatabaseSync(dbPath, { readOnly: true });
  } catch (error) {
    noteSuppressedError("codegraph-graph.openCodegraphDatabase", error, "probe");
    return null;
  }
}

export async function listCodegraphFilePaths(workspaceRoot: string): Promise<string[]> {
  const dbPath = codegraphDatabasePath(workspaceRoot);
  if (!existsSync(dbPath)) return [];

  const db = await openCodegraphDatabase(dbPath);
  if (!db) return [];

  try {
    const paths = await readDistinctFilePaths(db, new CooperativeSlice());
    return paths.map(normalizeDbPath).filter((rel) => rel.length > 0);
  } finally {
    db.close();
  }
}

interface SymbolRow {
  file_path: string;
  name: string;
  start_line: number;
  kind: string;
  export_boost: number;
}

function rankedFileEntries(
  nodes: ReadonlySet<string>,
  fileRanks: Record<string, number>,
  symbolsByFile: ReturnType<typeof groupByNormalizedPath>,
  chatPaths: ReadonlySet<string> | undefined
): RankedFileEntry[] {
  const rankedFiles: RankedFileEntry[] = [...nodes]
    .map((relPath) => {
      const fileRank = fileRanks[relPath] ?? 0;
      const symbols = chatPaths?.has(relPath)
        ? []
        : (symbolsByFile.get(relPath) ?? [])
            .map((row) => ({
              relPath,
              name: row.name,
              line: row.start_line,
              rank: fileRank * Number(row.export_boost ?? 1)
            }))
            .sort((a, b) => b.rank - a.rank)
            .slice(0, 12);
      return { relPath, fileRank, symbols };
    })
    .sort((a, b) => b.fileRank - a.fileRank);
  return rankedFiles;
}

export async function rankFilesFromCodegraph(input: {
  workspaceRoot: string;
  personalization: GraphPersonalization;
  chatPaths?: Set<string>;
}): Promise<{ rankedFiles: RankedFileEntry[]; edges: WeightedEdge[] } | null> {
  const dbPath = codegraphDatabasePath(input.workspaceRoot);
  if (!existsSync(dbPath)) return null;

  const db = await openCodegraphDatabase(dbPath);
  if (!db) return null;

  try {
    const slice = new CooperativeSlice();
    const rows = await readFileEdgeRows(db, CALL_EDGE_KINDS, EDGE_ROW_LIMIT, slice);
    await slice.yield();

    const nodes = new Set<string>();
    const edges: WeightedEdge[] = [];
    for (const row of rows) {
      const src = normalizeDbPath(row.src);
      const dst = normalizeDbPath(row.dst);
      if (!src || !dst) continue;
      nodes.add(src);
      nodes.add(dst);
      let weight = Math.sqrt(Number(row.cnt) || 1);
      if (row.kind === "calls") weight *= 1.5;
      if (input.chatPaths?.has(src)) weight *= 50;
      edges.push({ from: src, to: dst, weight });
    }

    await slice.yield();
    for (const rawPath of await readDistinctFilePaths(db, slice)) {
      const rel = normalizeDbPath(rawPath);
      if (rel) nodes.add(rel);
    }

    await slice.yield();
    const fileRanks = await computePageRankCooperatively(
      [...nodes],
      edges,
      input.personalization,
      slice
    );
    await slice.yield();

    const symbolRows = db
      .prepare(
        `SELECT file_path, name, start_line, kind,
                (CASE WHEN is_exported = 1 THEN 2.0 ELSE 1.0 END) AS export_boost
         FROM nodes
         WHERE kind NOT IN ('file', 'parameter', 'import')
         ORDER BY file_path, start_line
         LIMIT 5000`
      )
      .all() as SymbolRow[];
    await slice.yield();
    const symbolsByFile = groupByNormalizedPath(symbolRows);
    await slice.yield();

    const rankedFiles = rankedFileEntries(nodes, fileRanks, symbolsByFile, input.chatPaths);

    return { rankedFiles, edges };
  } finally {
    db.close();
  }
}

function groupByNormalizedPath(rows: SymbolRow[]): Map<string, SymbolRow[]> {
  const byPath = new Map<string, SymbolRow[]>();
  for (const row of rows) {
    const rel = normalizeDbPath(row.file_path);
    const bucket = byPath.get(rel);
    if (bucket) bucket.push(row);
    else byPath.set(rel, [row]);
  }
  return byPath;
}

function normalizeDbPath(filePath: string): string {
  return admitIndexedRelPath(filePath) ?? "";
}
