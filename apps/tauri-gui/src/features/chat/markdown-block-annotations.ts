/**
 * Rehype pass that annotates the rendered markdown tree with the structural
 * facts the Swift `MarkdownText` block views derive from their own block list,
 * so the React components stay dumb renderers:
 *
 * - `dataSectionDivider` on a top-level h1/h2 that follows a non-heading,
 *   non-rule block (`MarkdownText.shouldShowSectionSeparator`).
 * - `dataMarker` on every list item: `•` for bullets, `N.` for ordered lists
 *   (honoring `start`), absent for GFM task items (checkbox is the marker).
 * - Table column plan (`markdown-table-layout.ts`) on `<table>` plus row and
 *   column indices on rows/cells for zebra striping and dividers.
 *
 * Structural hast types are declared locally — the pass reads and writes
 * plain properties only.
 */

import { planTableColumns } from "./markdown-table-layout.js";

export interface HastLike {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastLike[];
}

const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

function elementChildren(node: HastLike): HastLike[] {
  return (node.children ?? []).filter((child) => child.type === "element");
}

function props(node: HastLike): Record<string, unknown> {
  node.properties ??= {};
  return node.properties;
}

export function hastText(node: HastLike): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(hastText).join("");
}

function classNames(node: HastLike): string[] {
  const raw = node.properties?.className;
  if (Array.isArray(raw)) return raw.map(String);
  return typeof raw === "string" ? raw.split(/\s+/) : [];
}

function annotateSections(root: HastLike): void {
  let previous: HastLike | null = null;
  for (const child of elementChildren(root)) {
    const tag = child.tagName ?? "";
    if (
      (tag === "h1" || tag === "h2") &&
      previous !== null &&
      !HEADING_TAGS.has(previous.tagName ?? "") &&
      previous.tagName !== "hr"
    ) {
      props(child).dataSectionDivider = "true";
    }
    previous = child;
  }
}

function annotateList(list: HastLike): void {
  const ordered = list.tagName === "ol";
  const startRaw = Number(list.properties?.start);
  const start = ordered && Number.isFinite(startRaw) ? startRaw : 1;
  let index = 0;
  for (const item of elementChildren(list)) {
    if (item.tagName !== "li") continue;
    const task = classNames(item).includes("task-list-item");
    if (!task) props(item).dataMarker = ordered ? `${start + index}.` : "•";
    props(item).dataListKind = ordered ? "ordered" : "bullet";
    index += 1;
  }
}

function tableRows(table: HastLike): { header: HastLike | null; body: HastLike[] } {
  let header: HastLike | null = null;
  const body: HastLike[] = [];
  for (const section of elementChildren(table)) {
    const rows = section.tagName === "tr" ? [section] : elementChildren(section);
    for (const row of rows) {
      if (row.tagName !== "tr") continue;
      if (section.tagName === "thead" && header === null) header = row;
      else body.push(row);
    }
  }
  return { header, body };
}

function isCodeOnly(cell: HastLike): boolean {
  const meaningful = (cell.children ?? []).filter(
    (child) => child.type !== "text" || (child.value ?? "").trim().length > 0
  );
  return meaningful.length === 1 && meaningful[0]?.tagName === "code";
}

function annotateTable(table: HastLike, chatFontSize: number): void {
  const { header, body } = tableRows(table);
  const cellTexts = (row: HastLike | null): string[] =>
    row ? elementChildren(row).map((cell) => hastText(cell)) : [];
  const plan = planTableColumns(cellTexts(header), body.map(cellTexts), chatFontSize);
  const tableProps = props(table);
  tableProps.dataTemplate = plan.template;
  tableProps.dataNaturalTotal = String(plan.naturalTotal);
  const mark = (row: HastLike, rowIndex: number, isHeader: boolean): void => {
    props(row).dataRow = isHeader ? "header" : String(rowIndex);
    props(row).dataLastRow = !isHeader && rowIndex === body.length - 1 ? "true" : "false";
    elementChildren(row).forEach((cell, column) => {
      const cellProps = props(cell);
      cellProps.dataCol = String(column);
      cellProps.dataLastCol = column === plan.widths.length - 1 ? "true" : "false";
      cellProps.dataPathCol = plan.path[column] ? "true" : "false";
      // A cell whose only run is inline code lays out on mono line metrics
      // in SwiftUI (no serif strut) — flag it so the cell uses them too.
      cellProps.dataCodeOnly = isCodeOnly(cell) ? "true" : "false";
    });
  };
  if (header) mark(header, -1, true);
  body.forEach((row, index) => mark(row, index, false));
}

function walk(node: HastLike, chatFontSize: number): void {
  if (node.type === "element") {
    if (node.tagName === "ul" || node.tagName === "ol") annotateList(node);
    if (node.tagName === "table") annotateTable(node, chatFontSize);
  }
  for (const child of node.children ?? []) walk(child, chatFontSize);
}

/** Pure annotator — exported for tests. */
export function annotateTranscriptBlocks(root: HastLike, chatFontSize: number): void {
  annotateSections(root);
  walk(root, chatFontSize);
}

/** Rehype plugin: `[rehypeTranscriptBlocks, { chatFontSize }]`. */
export function rehypeTranscriptBlocks(options: { chatFontSize: number }) {
  return (tree: HastLike): void => {
    annotateTranscriptBlocks(tree, options.chatFontSize);
  };
}

/** Reads a string annotation from a component's `node` prop. */
export function readAnnotation(node: unknown, key: string): string | undefined {
  if (typeof node !== "object" || node === null) return undefined;
  const properties = (node as HastLike).properties;
  const value = properties?.[key];
  return typeof value === "string" ? value : undefined;
}
