/**
 * Knowledge chunks from a DocumentArtifact:
 *
 *  - **Row-with-context** for tables: every tabular chunk repeats the file,
 *    sheet and header labels, and every row carries its address, so a row
 *    like `12500,13800` becomes `Kosten!A5:F5 · Posten: Lizenzkosten ·
 *    2025: 13,800.00 €` — findable by FTS and meaningful to the embedder.
 *  - **Unit chunks** for prose, each tagged with its unit `ref`
 *    (`p=4`, `slide=7`, `section=2`).
 *  - **One file card** per document: title, kind, sheets/slides/headings,
 *    date range and a short extract — the first level of two-level retrieval.
 */

import { formatRange } from "../utils/document-ref.js";
import type {
  DocumentArtifact,
  DocumentTable,
  DocumentTableRow,
  DocumentUnit
} from "../tools/document/types.js";
import type { CooperativeSteps } from "../utils/cooperative-slice.js";
import { countTokensBulk } from "../utils/tokenizer.js";
import {
  CHUNK_TARGET_TOKENS,
  MAX_TEXT_CHUNKS,
  chunkTextSteps
} from "./project-knowledge-text-chunks.js";
import {
  chunkCapLimitation,
  type ChunkedFile,
  type KnowledgeChunk
} from "./project-knowledge-chunking.js";

export const MAX_DOCUMENT_CHUNKS = 2_000; // @provenance cap
export const CARD_EXTRACT_CHARS = 600;

function rowText(table: DocumentTable, cells: string[]): string {
  const labels = table.headers ?? [];
  return cells
    .map((cell, i) => {
      const value = cell?.trim();
      if (!value) return "";
      const label = labels[i]?.trim();
      return label ? `${label}: ${value}` : value;
    })
    .filter(Boolean)
    .join(" · ");
}

function tableHeading(label: string, unit: DocumentUnit, table: DocumentTable): string {
  const where =
    table.sheet !== undefined
      ? `sheet ${table.sheet}`
      : unit.ref
        ? `${unit.ref} table ${table.index}`
        : `table ${table.index}`;
  const columns = table.headers?.filter((h) => h.trim()).join(" | ");
  return `${label} · ${where}${columns ? ` · columns: ${columns}` : ""}`;
}

/** Characters of the data cells in `rows` (the header row excluded); what a share of a table is measured in. */
function tableChars(table: DocumentTable, rows: readonly DocumentTableRow[] = table.rows): number {
  let chars = 0;
  for (const row of rows) {
    if (row.row === table.headerRow) continue;
    for (const cell of row.cells) chars += cell?.length ?? 0;
  }
  return chars;
}

/**
 * Row-with-context chunks for one table (header row excluded — it is in every
 * heading). Stops once `room` chunks exist; `share` is the part of the cell
 * characters before the row it stopped at.
 */
function* tableChunks(
  label: string,
  unit: DocumentUnit,
  table: DocumentTable,
  room: number
): CooperativeSteps<ItemChunks> {
  const heading = tableHeading(label, unit, table);
  const addressed = table.sheet !== undefined || Boolean(table.range);
  const quotedSheet = unit.ref?.includes("!") ? unit.ref.split("!")[0] : undefined;
  const chunks: KnowledgeChunk[] = [];
  let lines: string[] = [];
  let firstRow: number | null = null;
  let lastRow = 0;
  let tokens = countTokensBulk(heading);
  const flush = () => {
    if (lines.length === 0) return;
    const ref = addressed
      ? `${quotedSheet ? `${quotedSheet}!` : ""}${formatRange({ firstRow: firstRow!, lastRow, firstCol: 1, lastCol: table.columns.length })}`
      : unit.ref;
    chunks.push({
      text: `${heading}\n${lines.join("\n")}`,
      heading: table.sheet ?? unit.title ?? label,
      ...(ref ? { ref } : {})
    });
    lines = [];
    firstRow = null;
    tokens = countTokensBulk(heading);
  };
  let stoppedAt = table.rows.length;
  for (const [index, row] of table.rows.entries()) {
    if (row.row === table.headerRow) continue;
    const text = rowText(table, row.cells);
    if (!text) continue;
    const line = addressed ? `${row.ref} · ${text}` : text;
    const cost = countTokensBulk(line) + 1;
    if (lines.length > 0 && tokens + cost > CHUNK_TARGET_TOKENS) {
      flush();
      yield;
    }
    // This row would open chunk number room + 1.
    if (chunks.length >= room) {
      stoppedAt = index;
      break;
    }
    lines.push(line);
    firstRow ??= row.row;
    lastRow = row.row;
    tokens += cost;
  }
  flush();
  const size = tableChars(table);
  const kept = tableChars(table, table.rows.slice(0, stoppedAt));
  return { chunks, share: stoppedAt >= table.rows.length || size === 0 ? 1 : kept / size };
}

/** Prose of a unit without the markdown twins of its tables. */
function unitProse(unit: DocumentUnit): string {
  if (!unit.tables?.length) return unit.text;
  return unit.text
    .split("\n")
    .filter((line) => !line.trim().startsWith("|"))
    .join("\n");
}

/** Numeric date shapes; an `iso` that returns "" rejects a match whose day/month order is ambiguous. */
const DATE_PATTERNS: Array<{ re: RegExp; iso: (m: RegExpExecArray) => string }> = [
  {
    re: /\b((?:19|20)\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g,
    iso: (m) => `${m[1]}-${m[2]}-${m[3]}`
  },
  {
    re: /\b(0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.((?:19|20)\d{2})\b/g,
    iso: (m) => `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`
  },
  {
    re: /\b(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|[12]\d|3[01])\/((?:19|20)\d{2})\b/g,
    iso: (m) => {
      const a = Number(m[1]);
      const b = Number(m[2]);
      // Only a part above 12 says which one is the day; 03/04 stays unread.
      const [month, day] = a > 12 && b <= 12 ? [b, a] : b > 12 && a <= 12 ? [a, b] : [0, 0];
      return month
        ? `${m[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
        : "";
    }
  }
];

/** Earliest / latest calendar date mentioned in the text (bounded scan). */
export function documentDateRange(text: string): { from: string; to: string } | null {
  const sample = text.slice(0, 200_000);
  const dates: string[] = [];
  for (const { re, iso } of DATE_PATTERNS) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(sample)) !== null && dates.length < 5_000) {
      const date = iso(match);
      if (date) dates.push(date);
    }
  }
  if (dates.length === 0) return null;
  dates.sort();
  return { from: dates[0]!, to: dates[dates.length - 1]! };
}

/**
 * Rows examined between two pause points while looking for labels.
 * @provenance design
 */
const LABEL_ROWS_PER_STEP = 4_096;

/** Row labels (first filled cell of the leading data rows) say what the sheet is about. */
function* leadingRowLabels(table: DocumentTable, limit: number): CooperativeSteps<string[]> {
  const labels: string[] = [];
  for (let index = 0; index < table.rows.length && labels.length < limit; index++) {
    if (index % LABEL_ROWS_PER_STEP === 0) yield;
    const row = table.rows[index]!;
    if (row.row === table.headerRow) continue;
    const label = row.cells.find((cell) => cell.trim())?.trim() ?? "";
    if (label && !/^[-+]?[\d.,\s%€$]+$/.test(label)) labels.push(label);
  }
  return labels;
}

/**
 * Characters a prose read starts with; it grows only while whitespace leaves fewer than `limit` of them.
 * @provenance design
 */
const EXTRACT_READ_CHARS = 8_192;

/**
 * `text` with whitespace runs collapsed, trimmed and cut at `limit`. A prefix
 * gives the same head as the whole text, and collapsing a multi-megabyte file
 * for a few hundred characters costs hundreds of milliseconds.
 */
function collapsedHead(text: string, limit: number): string {
  for (let read = EXTRACT_READ_CHARS; ; read *= 4) {
    const head = text.length <= read ? text : text.slice(0, read);
    const flat = head.replace(/\s+/g, " ").trim();
    if (head.length === text.length || flat.length > limit) return flat.slice(0, limit);
  }
}

/** The first `limit` characters of the units' prose, whitespace collapsed; units are read only until they are filled. */
function proseExtract(units: readonly DocumentUnit[], limit: number): string {
  let extract = "";
  for (const unit of units) {
    if (extract.length > limit) break;
    const head = collapsedHead(unitProse(unit), limit);
    if (head) extract = extract ? `${extract} ${head}` : head;
  }
  return extract.slice(0, limit);
}

/** One line of the card's outline: a sheet with its columns and row labels, else the unit's title. */
function* outlineEntry(unit: DocumentUnit): CooperativeSteps<string> {
  const table = unit.tables?.[0];
  if (unit.kind === "sheet" && table) {
    const cols = table.headers
      ?.filter((h) => h.trim())
      .slice(0, 12)
      .join(", ");
    const labels = (yield* leadingRowLabels(table, 12)).join(", ");
    return `${unit.title ?? `sheet ${unit.index}`}${unit.hidden ? " (hidden)" : ""}${cols ? ` [${cols}]` : ""}${labels ? ` rows: ${labels}` : ""}`;
  }
  return unit.title ? `${unit.ref ?? unit.index}: ${unit.title}` : "";
}

/** The file card — level one of two-level retrieval. */
export function* buildFileCardSteps(
  artifact: DocumentArtifact,
  label: string
): CooperativeSteps<KnowledgeChunk> {
  const outline: string[] = [];
  for (const unit of artifact.units.slice(0, 40)) {
    const entry = yield* outlineEntry(unit);
    if (entry) outline.push(entry);
  }
  const range = documentDateRange(artifact.text);
  const extract = proseExtract(artifact.units, CARD_EXTRACT_CHARS);
  const lines = [
    `File: ${label} (${artifact.kind}, ${artifact.units.length} ${artifact.units[0]?.kind ?? "unit"}${artifact.units.length === 1 ? "" : "s"})`,
    ...(outline.length ? [`Contents: ${outline.join(" · ")}`] : []),
    ...(range
      ? [`Dates: ${range.from === range.to ? range.from : `${range.from} … ${range.to}`}`]
      : []),
    ...(extract ? [`Extract: ${extract}`] : [])
  ];
  return { text: lines.join("\n"), heading: "file card", kind: "card" };
}

/** Chunks one piece of a document produced, and the share of its content they cover. */
interface ItemChunks {
  chunks: KnowledgeChunk[];
  share: number;
}

interface ContentItem {
  /** Characters of content, the weight of this item in the document's coverage. */
  size: number;
  run: (room: number) => CooperativeSteps<ItemChunks>;
}

function* proseChunks(
  unit: DocumentUnit,
  prose: string,
  cap: number
): CooperativeSteps<ItemChunks> {
  const bounded = yield* chunkTextSteps(prose, cap);
  return {
    chunks: bounded.chunks.map((text) => ({
      text,
      ...(unit.title ? { heading: unit.title } : {}),
      ...(unit.ref ? { ref: unit.ref } : {})
    })),
    share: bounded.coveredShare
  };
}

/** Tables, then prose, unit by unit — the order chunks are kept in. */
function* contentItems(artifact: DocumentArtifact, label: string): Generator<ContentItem> {
  for (const unit of artifact.units) {
    for (const table of unit.tables ?? []) {
      yield { size: tableChars(table), run: (room) => tableChunks(label, unit, table, room) };
    }
    // Sheets are all table; only the sheet notes line would remain.
    if (unit.kind === "sheet" && unit.tables?.length) continue;
    const prose = unitProse(unit).trim();
    if (!prose) continue;
    yield {
      size: prose.length,
      run: (room) => proseChunks(unit, prose, Math.min(room, MAX_TEXT_CHUNKS))
    };
  }
}

/**
 * Card + table rows with context + prose chunks with unit refs, up to
 * `MAX_DOCUMENT_CHUNKS`. A cap (the document's, or one unit's text cap) leaves
 * a limitation naming how much of the content the chunks cover; the total is
 * the sizes of the pieces, not a chunking pass over them.
 */
export function* chunkDocumentArtifactSteps(
  artifact: DocumentArtifact,
  label: string
): CooperativeSteps<ChunkedFile> {
  const chunks: KnowledgeChunk[] = [yield* buildFileCardSteps(artifact, label)];
  let total = 0;
  let covered = 0;
  let truncated = false;
  for (const item of contentItems(artifact, label)) {
    yield;
    total += item.size;
    if (chunks.length >= MAX_DOCUMENT_CHUNKS) {
      truncated ||= item.size > 0;
      continue;
    }
    const done = yield* item.run(MAX_DOCUMENT_CHUNKS - chunks.length);
    chunks.push(...done.chunks);
    covered += item.size * done.share;
    if (done.share < 1) truncated = true;
  }
  return {
    chunks,
    ...(truncated
      ? { limitation: chunkCapLimitation(chunks.length, covered / total, "content") }
      : {})
  };
}
