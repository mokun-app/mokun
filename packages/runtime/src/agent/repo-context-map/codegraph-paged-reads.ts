import type { CooperativeSlice } from "../../utils/cooperative-slice.js";

export interface SqliteDatabase {
  prepare(sql: string): { all(...params: unknown[]): unknown[] };
  close(): void;
}

export interface FileEdgeRow {
  src: string;
  dst: string;
  kind: string;
  cnt: number;
}

// Page sizes keep one synchronous SQLite call at a few tens of milliseconds.
// @provenance design
const NODE_PAGE = 5_000;
// @provenance design
const EDGE_PAGE = 4_000;
// @provenance design
const PATH_PAGE = 1_000;

export async function readDistinctFilePaths(
  db: SqliteDatabase,
  slice: CooperativeSlice
): Promise<string[]> {
  const page = db.prepare(
    `SELECT DISTINCT file_path FROM nodes WHERE file_path > ? ORDER BY file_path LIMIT ${PATH_PAGE}`
  );
  const paths: string[] = [];
  let after = "";
  for (;;) {
    const rows = page.all(after) as Array<{ file_path: string }>;
    for (const row of rows) paths.push(row.file_path);
    if (rows.length < PATH_PAGE) return paths;
    after = rows[rows.length - 1]!.file_path;
    await slice.yield();
  }
}

/**
 * File-level edge counts for the given edge kinds, strongest first. Same rows as grouping the
 * edges table by (source file, target file, kind) in SQL, but aggregated here from keyset pages so
 * the main thread is never held by one multi-second JOIN; ties on count order by path then kind.
 */
export async function readFileEdgeRows(
  db: SqliteDatabase,
  kinds: readonly string[],
  limit: number,
  slice: CooperativeSlice
): Promise<FileEdgeRow[]> {
  const files: string[] = [];
  const fileIndex = new Map<string, number>();
  const nodeFile = new Map<string, number>();

  const nodePage = db.prepare(
    `SELECT rowid AS rid, id, file_path FROM nodes WHERE rowid > ? ORDER BY rowid LIMIT ${NODE_PAGE}`
  );
  let after = 0;
  for (;;) {
    const rows = nodePage.all(after) as Array<{ rid: number; id: string; file_path: string }>;
    for (const row of rows) {
      let index = fileIndex.get(row.file_path);
      if (index === undefined) {
        index = files.length;
        files.push(row.file_path);
        fileIndex.set(row.file_path, index);
      }
      nodeFile.set(row.id, index);
    }
    if (rows.length < NODE_PAGE) break;
    after = rows[rows.length - 1]!.rid;
    await slice.yield();
  }

  const kindIndex = new Map(kinds.map((kind, i) => [kind, i]));
  const counts = new Map<number, number>();
  // `+kind` keeps the planner on the rowid range instead of sorting a kind-index scan per page.
  const edgePage = db.prepare(
    `SELECT rowid AS rid, source, target, kind FROM edges
     WHERE rowid > ? AND +kind IN (${kinds.map(() => "?").join(", ")})
     ORDER BY rowid LIMIT ${EDGE_PAGE}`
  );
  const fileCount = files.length;
  after = 0;
  for (;;) {
    const rows = edgePage.all(after, ...kinds) as Array<{
      rid: number;
      source: string;
      target: string;
      kind: string;
    }>;
    for (const row of rows) {
      const from = nodeFile.get(row.source);
      const to = nodeFile.get(row.target);
      if (from === undefined || to === undefined) continue;
      const key = (from * fileCount + to) * kinds.length + kindIndex.get(row.kind)!;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (rows.length < EDGE_PAGE) break;
    after = rows[rows.length - 1]!.rid;
    await slice.yield();
  }

  await slice.yield();
  return strongestGroups(counts, files, kinds, limit, slice);
}

async function strongestGroups(
  counts: Map<number, number>,
  files: string[],
  kinds: readonly string[],
  limit: number,
  slice: CooperativeSlice
): Promise<FileEdgeRow[]> {
  const fileOrder = orderOf(files);
  const kindOrder = orderOf(kinds);
  const kindCount = kinds.length;
  const fileCount = files.length;

  // Bucket by count, keyed by path-then-kind position: only the strongest buckets get sorted.
  const byCount = new Map<number, number[]>();
  for (const [key, cnt] of counts) {
    const kind = key % kindCount;
    const pair = (key - kind) / kindCount;
    const to = pair % fileCount;
    const from = (pair - to) / fileCount;
    const position = (fileOrder[from]! * fileCount + fileOrder[to]!) * kindCount + kindOrder[kind]!;
    const bucket = byCount.get(cnt);
    if (bucket) bucket.push(position);
    else byCount.set(cnt, [position]);
    if (slice.expired()) await slice.yield();
  }

  await slice.yield();
  const fileAt = invertOrder(fileOrder);
  const kindAt = invertOrder(kindOrder);
  const rows: FileEdgeRow[] = [];
  for (const cnt of [...byCount.keys()].sort((a, b) => b - a)) {
    for (const position of Float64Array.from(byCount.get(cnt)!).sort()) {
      if (rows.length >= limit) return rows;
      const kind = position % kindCount;
      const pair = (position - kind) / kindCount;
      const to = pair % fileCount;
      rows.push({
        src: files[fileAt[(pair - to) / fileCount]!]!,
        dst: files[fileAt[to]!]!,
        kind: kinds[kindAt[kind]!]!,
        cnt
      });
    }
  }
  return rows;
}

/** Position of each value in ascending order, so group sorting compares integers not strings. */
function orderOf(values: readonly string[]): number[] {
  const sorted = values.map((_, i) => i).sort((a, b) => (values[a]! < values[b]! ? -1 : 1));
  const order = new Array<number>(values.length);
  sorted.forEach((valueIndex, position) => {
    order[valueIndex] = position;
  });
  return order;
}

function invertOrder(order: number[]): number[] {
  const inverse = new Array<number>(order.length);
  order.forEach((position, valueIndex) => {
    inverse[position] = valueIndex;
  });
  return inverse;
}
