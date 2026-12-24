/**
 * Native PPTX reader — one addressed unit per slide (`slide=N`, presentation
 * order from `presentation.xml`, not file names). Per slide: shape text with
 * bullet levels, tables as grids (`table=N` across the deck), chart data from
 * `ppt/charts/*.xml` (categories × series), SmartArt text and speaker notes.
 * The same reader serves full reads and `slides=` reads.
 */

import { tableToMarkdown } from "../table-render.js";
import type { DocumentTable, DocumentUnit } from "../types.js";
import {
  attr,
  childElements,
  collectText,
  findAll,
  findAllDeep,
  findFirst,
  firstChild,
  localName,
  ownText,
  slideListEntries,
  type XmlElement
} from "../../../utils/xml-lite.js";
import { isActiveArchiveEntry } from "../source-admission.js";
import { openZip, type ZipParts } from "../zip-read.js";
import { buildGrid, drawingParagraphText, parsePart, readRelationships } from "./ooxml.js";

import { truncate } from "../../../utils/text-utils.js";
const REL_SLIDE = /\/slide$/;
const REL_NOTES = /\/notesSlide$/;
const REL_CHART = /\/chart$/;
const REL_DIAGRAM_DATA = /\/diagramData$/;

interface SlideContext {
  zip: ZipParts;
  part: string;
  rels: ReturnType<typeof readRelationships>;
  tables: DocumentTable[];
  tableCounter: { value: number };
}

function slideOrder(zip: ZipParts): string[] {
  const presentation = parsePart(zip, "ppt/presentation.xml");
  const rels = readRelationships(zip, "ppt/presentation.xml");
  const ordered = presentation
    ? slideListEntries(presentation)
        .map((entry) => rels.get(entry.rId))
        .filter((rel): rel is NonNullable<typeof rel> => Boolean(rel && REL_SLIDE.test(rel.type)))
        .map((rel) => rel.target)
    : [];
  if (ordered.length > 0) return ordered;
  // Fallback: numeric file order.
  return zip.names
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
}

function shapeText(shape: XmlElement): string[] {
  const body = firstChild(shape, "txBody");
  if (!body) return [];
  return childElements(body, "p")
    .map((paragraph) => {
      const text = drawingParagraphText(paragraph).trim();
      if (!text) return "";
      const props = firstChild(paragraph, "pPr");
      const level = Number(props ? (attr(props, "lvl") ?? 0) : 0) || 0;
      return level > 0 ? `${"  ".repeat(level)}- ${text}` : text;
    })
    .filter(Boolean);
}

function placeholderType(shape: XmlElement): string | undefined {
  const nv = firstChild(shape, "nvSpPr");
  const ph = nv ? findFirst(nv, "ph") : undefined;
  return ph ? (attr(ph, "type") ?? "body") : undefined;
}

function tableGrid(table: XmlElement): string[][] {
  const rows = childElements(table, "tr").map((row) =>
    childElements(row, "tc").map((cell) => ({
      text: childElements(firstChild(cell, "txBody") ?? cell, "p")
        .map((p) => drawingParagraphText(p).trim())
        .filter(Boolean)
        .join(" "),
      span: Number(attr(cell, "gridSpan") ?? 1) || 1,
      continueMerge: attr(cell, "hMerge") === "1" || attr(cell, "vMerge") === "1"
    }))
  );
  // hMerge continuations already occupy a grid slot, so their span is 1.
  return buildGrid(
    rows.map((cells) => cells.map((c) => (c.continueMerge ? { ...c, span: 1 } : c)))
  );
}

function pushTable(grid: string[][], ctx: SlideContext, lines: string[], label?: string): void {
  const rows = grid.filter((row) => row.some((cell) => cell.trim()));
  if (rows.length === 0) return;
  ctx.tableCounter.value += 1;
  const index = ctx.tableCounter.value;
  const table: DocumentTable = {
    index,
    columns: rows[0]!.map((_, i) => String(i + 1)),
    headerRow: 1,
    headers: rows[0]!,
    rows: rows.map((cells, i) => ({ row: i + 1, ref: `table=${index}`, cells }))
  };
  ctx.tables.push(table);
  lines.push(`[${label ? `${label} ` : ""}table=${index}]`, tableToMarkdown(table));
}

function seriesValues(element: XmlElement | undefined): string[] {
  if (!element) return [];
  const cache =
    findFirst(element, "strCache") ??
    findFirst(element, "numCache") ??
    findFirst(element, "multiLvlStrCache");
  if (!cache) return [];
  const points = findAll(cache, "pt");
  const count =
    Number(attr(firstChild(cache, "ptCount") ?? cache, "val") ?? points.length) || points.length;
  const values = Array.from({ length: count }, () => "");
  for (const pt of points) {
    const idx = Number(attr(pt, "idx") ?? -1);
    if (idx >= 0 && idx < values.length) values[idx] = ownText(firstChild(pt, "v")).trim();
  }
  return values;
}

/** Chart part → category × series grid (+ title). */
export function readChartGrid(chart: XmlElement): { title?: string; grid: string[][] } | null {
  const series = findAllDeep(chart, "ser");
  if (series.length === 0) return null;
  const titleEl = findFirst(chart, "title");
  const title = titleEl ? collectText(titleEl).trim() : "";
  const categories = seriesValues(firstChild(series[0]!, "cat") ?? firstChild(series[0]!, "xVal"));
  const columns = series.map((ser, i) => {
    const tx = firstChild(ser, "tx");
    const name = tx ? (seriesValues(tx)[0] ?? ownText(firstChild(tx, "v"))).trim() : "";
    return {
      name: name || `Series ${i + 1}`,
      values: seriesValues(firstChild(ser, "val") ?? firstChild(ser, "yVal"))
    };
  });
  const rowCount = Math.max(categories.length, ...columns.map((c) => c.values.length));
  const grid = [
    ["Category", ...columns.map((c) => c.name)],
    ...Array.from({ length: rowCount }, (_, r) => [
      categories[r] ?? String(r + 1),
      ...columns.map((c) => c.values[r] ?? "")
    ])
  ];
  return { ...(title ? { title } : {}), grid };
}

function graphicFrame(frame: XmlElement, ctx: SlideContext, lines: string[]): void {
  const table = findFirst(frame, "tbl");
  if (table) {
    pushTable(tableGrid(table), ctx, lines);
    return;
  }
  const chartRef = findFirst(frame, "chart");
  const chartRel = chartRef ? ctx.rels.get(attr(chartRef, "id") ?? "") : undefined;
  if (chartRel && REL_CHART.test(chartRel.type)) {
    const chart = parsePart(ctx.zip, chartRel.target);
    const parsed = chart ? readChartGrid(chart) : null;
    if (parsed) {
      if (parsed.title) lines.push(`Chart: ${parsed.title}`);
      pushTable(parsed.grid, ctx, lines, "chart data");
    }
    return;
  }
  const relIds = findFirst(frame, "relIds");
  const dataRel = relIds ? ctx.rels.get(attr(relIds, "dm") ?? "") : undefined;
  if (dataRel && REL_DIAGRAM_DATA.test(dataRel.type)) {
    const data = parsePart(ctx.zip, dataRel.target);
    if (data) {
      const items = findAllDeep(data, "pt")
        .map((pt) => {
          const t = firstChild(pt, "t");
          return t
            ? childElements(t, "p")
                .map((p) => drawingParagraphText(p).trim())
                .filter(Boolean)
                .join(" ")
            : "";
        })
        .filter(Boolean);
      if (items.length) lines.push("SmartArt:", ...items.map((item) => `- ${item}`));
    }
  }
}

interface SlideOut {
  title?: string;
  lines: string[];
  /** Text shapes with their largest run size (hundredths of a point), for slides without a title placeholder. */
  sized: Array<{ text: string; size: number }>;
}

/** Largest explicit run size in a shape (`a:rPr sz`), 0 when none is set. */
function largestRunSize(shape: XmlElement): number {
  return Math.max(0, ...findAllDeep(shape, "rPr").map((rPr) => Number(attr(rPr, "sz") ?? 0) || 0));
}

/**
 * The slide's name when no title placeholder carries it: the one text shape set
 * clearly larger than every other (a deck's kicker line repeats small on every
 * slide and must not name them all), else the first plain text line.
 */
function untitledSlideTitle(out: SlideOut): string | undefined {
  const bySize = [...out.sized].sort((a, b) => b.size - a.size);
  const [first, second] = bySize;
  if (first && first.size > 0 && (!second || first.size > second.size)) {
    return truncate(first.text, 80, "");
  }
  return out.lines
    .find((line) => line.trim() && !/^\s*[[|#-]/.test(line) && !line.startsWith("Chart:"))
    ?.trim()
    .slice(0, 80);
}

function walkShapes(tree: XmlElement, ctx: SlideContext, out: SlideOut): void {
  for (const child of tree.children) {
    if (typeof child === "string") continue;
    const name = localName(child.name);
    if (name === "sp") {
      const texts = shapeText(child);
      if (texts.length === 0) continue;
      const type = placeholderType(child);
      if ((type === "title" || type === "ctrTitle") && !out.title) {
        out.title = texts.join(" ");
        out.lines.unshift(`# ${out.title}`);
      } else if (type === "sldNum" || type === "dt" || type === "ftr") {
        continue;
      } else {
        out.lines.push(...texts);
        out.sized.push({ text: texts.join(" ").trim(), size: largestRunSize(child) });
      }
    } else if (name === "graphicFrame") {
      graphicFrame(child, ctx, out.lines);
    } else if (name === "grpSp") {
      walkShapes(child, ctx, out);
    } else if (name === "pic") {
      const descr = attr(findFirst(child, "cNvPr") ?? child, "descr");
      if (descr?.trim()) out.lines.push(`[image: ${descr.trim()}]`);
    }
  }
}

function notesText(ctx: SlideContext): string {
  const notesRel = [...ctx.rels.values()].find((rel) => REL_NOTES.test(rel.type));
  const notes = notesRel ? parsePart(ctx.zip, notesRel.target) : null;
  if (!notes) return "";
  return findAllDeep(notes, "sp")
    .filter((shape) => placeholderType(shape) === "body")
    .flatMap((shape) => shapeText(shape))
    .join("\n")
    .trim();
}

/**
 * The name a reader shows for one slide part — the same rule as the read view
 * (title placeholder, else the clearly largest text, else the first line), for
 * callers that hold the package in memory (edit ops reporting what they hit).
 */
export function pptxSlideTitle(zip: ZipParts, part: string): string | undefined {
  const slide = parsePart(zip, part);
  const tree = slide ? findFirst(slide, "spTree") : null;
  if (!tree) return undefined;
  const ctx: SlideContext = {
    zip,
    part,
    rels: readRelationships(zip, part),
    tables: [],
    tableCounter: { value: 0 }
  };
  const out: SlideOut = { lines: [], sized: [] };
  walkShapes(tree, ctx, out);
  return out.title ?? untitledSlideTitle(out);
}

export async function readPptxUnits(filePath: string): Promise<DocumentUnit[]> {
  const zip = await openZip(
    filePath,
    (name) => (name.endsWith(".xml") || name.endsWith(".rels")) && !isActiveArchiveEntry(name)
  );
  const tableCounter = { value: 0 };
  const units: DocumentUnit[] = [];
  slideOrder(zip).forEach((part, i) => {
    const slide = parsePart(zip, part);
    if (!slide) return;
    const tree = findFirst(slide, "spTree");
    const ctx: SlideContext = {
      zip,
      part,
      rels: readRelationships(zip, part),
      tables: [],
      tableCounter
    };
    const out: SlideOut = { lines: [], sized: [] };
    if (tree) {
      walkShapes(tree, ctx, out);
    } else {
      // Non-standard slide without a shape tree: keep its text runs.
      out.lines.push(
        ...findAllDeep(slide, "t")
          .map((t) => ownText(t).trim())
          .filter(Boolean)
      );
    }
    const notes = notesText(ctx);
    if (notes) out.lines.push("", `Speaker notes:\n${notes}`);
    const text = out.lines.join("\n").trim();
    if (!text) return;
    const index = i + 1;
    // No title placeholder: the clearly largest text, else the first plain line, names the slide.
    if (!out.title) {
      const fallbackTitle = untitledSlideTitle(out);
      if (fallbackTitle) out.title = fallbackTitle;
    }
    units.push({
      kind: "slide",
      index,
      ...(out.title ? { title: out.title } : {}),
      ref: `slide=${index}`,
      text,
      ...(ctx.tables.length ? { tables: ctx.tables } : {})
    });
  });
  return units;
}
