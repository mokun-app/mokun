/**
 * PDF text layer → reading-order text with lines, columns and simple tables
 * Pure: takes pdfjs text items in page
 * coordinates, returns text + recognised table grids. No new dependency.
 *
 * - Lines: items grouped by baseline (tolerance ∝ font size), sorted left→right,
 *   spaces inserted from real gaps (pdfjs joins words with or without spaces).
 * - Columns: a vertical gutter in the middle band that prose lines on BOTH
 *   sides never cross splits the page into left-then-right reading order.
 * - Tables: runs of ≥2 consecutive multi-cell lines whose cell starts align
 *   to shared column anchors render as a markdown grid.
 */

import { tableToMarkdown } from "../table-render.js";
import type { DocumentTable } from "../types.js";

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  /** Font height in page units. */
  size: number;
}

interface Line {
  y: number;
  size: number;
  items: PdfTextItem[];
}

interface LaidLine {
  y: number;
  size: number;
  cells: Array<{ x: number; text: string }>;
}

export interface PdfPageLayout {
  text: string;
  tables: DocumentTable[];
}

function groupLines(items: PdfTextItem[]): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const item of sorted) {
    const size = item.size > 0 ? item.size : 10;
    const line = lines.find(
      (candidate) =>
        Math.abs(candidate.y - item.y) <= Math.max(2, 0.45 * Math.min(size, candidate.size))
    );
    if (line) {
      line.items.push(item);
      line.size = Math.max(line.size, size);
    } else {
      lines.push({ y: item.y, size, items: [item] });
    }
  }
  for (const line of lines) line.items.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
}

/** Split a line into cells at gaps wider than ~2 em; join words inside cells. */
function layLine(line: Line): LaidLine {
  const cells: Array<{ x: number; text: string }> = [];
  let current: { x: number; text: string; end: number } | null = null;
  for (const item of line.items) {
    const size = item.size > 0 ? item.size : line.size;
    if (!current) {
      current = { x: item.x, text: item.str, end: item.x + item.width };
      continue;
    }
    const gap = item.x - current.end;
    if (gap > 2 * size) {
      cells.push({ x: current.x, text: current.text });
      current = { x: item.x, text: item.str, end: item.x + item.width };
      continue;
    }
    const needsSpace =
      gap > 0.18 * size && !current.text.endsWith(" ") && !item.str.startsWith(" ");
    current.text += (needsSpace ? " " : "") + item.str;
    current.end = Math.max(current.end, item.x + item.width);
  }
  if (current) cells.push({ x: current.x, text: current.text });
  return {
    y: line.y,
    size: line.size,
    cells: cells
      .map((cell) => ({ x: cell.x, text: cell.text.replace(/\s+/g, " ").trim() }))
      .filter((cell) => cell.text)
  };
}

/** x of a vertical gutter in the middle band that splits two prose columns, if any. */
function findColumnGutter(lines: Line[], pageWidth: number): number | null {
  if (lines.length < 8 || pageWidth <= 0) return null;
  const lo = pageWidth * 0.3;
  const hi = pageWidth * 0.7;
  const step = 2;
  let best: { x: number; width: number } | null = null;
  let runStart: number | null = null;
  const crosses = (x: number) =>
    lines.some((line) => line.items.some((item) => item.x < x && item.x + item.width > x));
  for (let x = lo; x <= hi; x += step) {
    if (!crosses(x)) {
      runStart ??= x;
    } else if (runStart !== null) {
      const width = x - runStart;
      if (!best || width > best.width) best = { x: runStart + width / 2, width };
      runStart = null;
    }
  }
  if (runStart !== null) {
    const width = hi - runStart;
    if (!best || width > best.width) best = { x: runStart + width / 2, width };
  }
  if (!best || best.width < 6) return null;
  const gutter = best.x;
  const both = lines.filter(
    (line) =>
      line.items.some((i) => i.x + i.width <= gutter) && line.items.some((i) => i.x >= gutter)
  );
  if (both.length / lines.length < 0.5) return null;
  // Prose on both sides (tables have short cells and should not be split).
  const avg = (side: "left" | "right") => {
    const lens = lines
      .map(
        (line) =>
          line.items
            .filter((i) => (side === "left" ? i.x + i.width <= gutter : i.x >= gutter))
            .map((i) => i.str)
            .join("").length
      )
      .filter((n) => n > 0);
    return lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.length);
  };
  return avg("left") >= 25 && avg("right") >= 25 ? gutter : null;
}

function clusterAnchors(xs: number[], tolerance: number): number[] {
  const sorted = [...xs].sort((a, b) => a - b);
  const anchors: number[] = [];
  for (const x of sorted) {
    const last = anchors[anchors.length - 1];
    if (last === undefined || x - last > tolerance) anchors.push(x);
  }
  return anchors;
}

/** Turn a run of multi-cell lines into a table when the cells align. */
function tableFromRun(run: LaidLine[], index: number): DocumentTable | null {
  if (run.length < 2) return null;
  const size = run.reduce((a, l) => a + l.size, 0) / run.length;
  const anchors = clusterAnchors(
    run.flatMap((line) => line.cells.map((cell) => cell.x)),
    Math.max(4, size * 1.2)
  );
  if (anchors.length < 2) return null;
  const aligned = run.filter((line) =>
    line.cells.every((cell) => anchors.some((a) => Math.abs(a - cell.x) <= Math.max(4, size * 1.2)))
  ).length;
  if (aligned / run.length < 0.8) return null;
  const rows = run.map((line, i) => {
    const cells = anchors.map(() => "");
    for (const cell of line.cells) {
      let nearest = 0;
      for (let k = 1; k < anchors.length; k++) {
        if (Math.abs(anchors[k]! - cell.x) < Math.abs(anchors[nearest]! - cell.x)) nearest = k;
      }
      cells[nearest] = cells[nearest] ? `${cells[nearest]} ${cell.text}` : cell.text;
    }
    return { row: i + 1, ref: `table=${index}`, cells };
  });
  return {
    index,
    columns: anchors.map((_, i) => String(i + 1)),
    headers: rows[0]!.cells,
    headerRow: 1,
    rows
  };
}

/**
 * A run of two-cell lines whose cells are prose (long, sentence-like) is a
 * two-column text region, not a table: read the left column, then the right.
 */
function proseColumns(run: LaidLine[]): string | null {
  if (run.length < 3 || run.some((line) => line.cells.length !== 2)) return null;
  const lengths = run
    .flatMap((line) => line.cells.map((cell) => cell.text.length))
    .sort((a, b) => a - b);
  const median = lengths[Math.floor(lengths.length / 2)] ?? 0;
  const numeric = run
    .flatMap((line) => line.cells)
    .filter((cell) => /^[-+]?[\d.,%€$\s]+$/.test(cell.text)).length;
  if (median < 20 || numeric > 0) return null;
  const left = run.map((line) => line.cells[0]!.text).join("\n");
  const right = run.map((line) => line.cells[1]!.text).join("\n");
  return `${left}\n\n${right}`;
}

function renderBlock(lines: LaidLine[], tables: DocumentTable[], tableBase: number): string {
  const out: string[] = [];
  let i = 0;
  let previous: LaidLine | null = null;
  while (i < lines.length) {
    const line = lines[i]!;
    if (line.cells.length >= 2) {
      let j = i;
      while (j < lines.length && lines[j]!.cells.length >= 2) j++;
      const columns = proseColumns(lines.slice(i, j));
      if (columns) {
        if (out.length && out[out.length - 1] !== "") out.push("");
        out.push(columns, "");
        previous = lines[j - 1]!;
        i = j;
        continue;
      }
      const table = tableFromRun(lines.slice(i, j), tableBase + tables.length + 1);
      if (table) {
        tables.push(table);
        if (out.length && out[out.length - 1] !== "") out.push("");
        out.push(tableToMarkdown(table), "");
        previous = lines[j - 1]!;
        i = j;
        continue;
      }
    }
    if (
      previous &&
      previous.y - line.y > 1.8 * Math.max(line.size, previous.size) &&
      out[out.length - 1] !== ""
    ) {
      out.push("");
    }
    out.push(line.cells.map((cell) => cell.text).join("  "));
    previous = line;
    i++;
  }
  return out
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Lay out one page. `tableBase` numbers tables across the document so a
 * `table=N` ref is stable per file.
 */
export function layoutPdfPage(
  items: PdfTextItem[],
  pageWidth: number,
  tableBase = 0
): PdfPageLayout {
  const textItems = items.filter((item) => item.str.trim() !== "");
  if (textItems.length === 0) return { text: "", tables: [] };
  const lines = groupLines(textItems);
  const gutter = findColumnGutter(lines, pageWidth);
  const tables: DocumentTable[] = [];
  if (gutter === null) {
    return { text: renderBlock(lines.map(layLine), tables, tableBase), tables };
  }
  const side = (predicate: (item: PdfTextItem) => boolean) =>
    groupLines(textItems.filter(predicate)).map(layLine);
  const left = renderBlock(
    side((i) => i.x + i.width / 2 < gutter),
    tables,
    tableBase
  );
  const right = renderBlock(
    side((i) => i.x + i.width / 2 >= gutter),
    tables,
    tableBase
  );
  return { text: [left, right].filter(Boolean).join("\n\n"), tables };
}
