/**
 * Windowed document reads: `ref` anchors,
 * unit indexes and line offset/limit over one cached DocumentArtifact. Every
 * window that stops early ends with a ready-to-call continuation, so the tail
 * of a large file is always reachable and a small model only copies the ref.
 */

import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";
import { tableToMarkdown } from "./table-render.js";
import {
  columnLetters,
  formatRefAnchor,
  parseRangeBounds,
  parseRefAnchor,
  type RefAnchor
} from "../../utils/document-ref.js";
import { formatDocumentUnit } from "./disclosure.js";
import type { DocumentArtifact, DocumentTable, DocumentUnit } from "./types.js";

/**
 * Window sizes for the default context window, scaled to the live one
 * (`scaleToolBudget`). The char window stays under the high-signal tool-result
 * history limit (48k chars), which scales the same way.
 */
export const DOCUMENT_WINDOW_CHARS = 40_000; // @provenance derived base at the default window; scaleToolBudget scales it to the live one
export const SHEET_WINDOW_ROWS = 400; // @provenance derived base at the default window; scaleToolBudget scales it to the live one
export const TEXT_WINDOW_LINES = 400; // @provenance derived base at the default window; scaleToolBudget scales it to the live one

export interface DocumentWindowRequest {
  /** Path the model used — continuation refs are built from it. */
  file: string;
  anchor?: RefAnchor | null;
  unitIndexes?: number[];
  /** 1-based line offset into the projected text. */
  offset?: number;
  limit?: number;
  maxChars?: number;
}

export interface DocumentWindow {
  text: string;
  /** Ready-to-call continuation ref (absent when the window reached the end). */
  next?: string;
}

function sheetNameMatches(unit: DocumentUnit, sheet: string): boolean {
  const title = (unit.title ?? "").trim().toLowerCase();
  return title === sheet.trim().toLowerCase();
}

function header(artifact: DocumentArtifact, file: string, what: string): string {
  const partial = artifact.extractionOutcome === "partial" ? " · partial" : "";
  return `[${file} · ${artifact.kind} · ${artifact.units.length} unit(s)${partial} · ${what}]`;
}

function continuation(window: DocumentWindow): string {
  return window.next
    ? `${window.text}\n\n[more: workspace_read ${JSON.stringify({ ref: window.next })}]`
    : window.text;
}

function sliceTable(table: DocumentTable, firstCol: number, lastCol: number): DocumentTable {
  const from = Math.max(1, firstCol) - 1;
  const to = Number.isFinite(lastCol)
    ? Math.min(table.columns.length, lastCol)
    : table.columns.length;
  return {
    ...table,
    columns: table.columns.slice(from, to),
    ...(table.headers ? { headers: table.headers.slice(from, to) } : {}),
    rows: table.rows.map((row) => ({ ...row, cells: row.cells.slice(from, to) }))
  };
}

function readSheetWindow(
  artifact: DocumentArtifact,
  request: DocumentWindowRequest,
  anchor: Extract<RefAnchor, { kind: "range" }>
): DocumentWindow {
  const sheets = artifact.units.filter((unit) => unit.kind === "sheet" && unit.tables?.length);
  const unit = anchor.sheet ? sheets.find((u) => sheetNameMatches(u, anchor.sheet!)) : sheets[0];
  if (!unit) {
    const names = sheets
      .map((u) => u.title)
      .filter(Boolean)
      .join(", ");
    return {
      text: `Error: no sheet "${anchor.sheet ?? ""}" in ${request.file}. Sheets: ${names || "(none)"}.`
    };
  }
  const table = unit.tables![0]!;
  const bounds = parseRangeBounds(anchor.range);
  if (!bounds) return { text: `Error: "${anchor.range}" is not a cell range (use e.g. A1:F40).` };
  const inRange = table.rows.filter(
    (row) => row.row >= bounds.firstRow && row.row <= bounds.lastRow
  );
  const sliced = sliceTable({ ...table, rows: inRange }, bounds.firstCol, bounds.lastCol);
  const maxChars = request.maxChars ?? scaleToolBudget(DOCUMENT_WINDOW_CHARS);
  let shown = sliced.rows.slice(0, scaleToolBudget(SHEET_WINDOW_ROWS));
  while (shown.length > 1 && latinEquivalentLength(tableToMarkdown(sliced, shown)) > maxChars) {
    shown = shown.slice(0, Math.floor(shown.length * 0.75));
  }
  // Keep the header row in view when the window starts below it.
  const headerRow =
    table.headerRow !== undefined && shown[0] && table.headerRow < shown[0].row
      ? sliceTable(
          { ...table, rows: table.rows.filter((row) => row.row === table.headerRow) },
          bounds.firstCol,
          bounds.lastCol
        ).rows
      : [];
  // The sheet part of `'Name'!A1:C9`; a single-table file's ref is the range alone.
  const sheetLabel = unit.ref
    ? unit.ref.slice(0, Math.max(0, unit.ref.lastIndexOf("!")))
    : (unit.title ?? "");
  const lastShown = shown[shown.length - 1];
  const remaining = lastShown ? sliced.rows.filter((row) => row.row > lastShown.row) : [];
  const lastCol = Number.isFinite(bounds.lastCol) ? bounds.lastCol : table.columns.length;
  const firstLetter = columnLetters(bounds.firstCol);
  const window: DocumentWindow = {
    text: [
      header(artifact, request.file, `${sheetLabel ? `${sheetLabel}!` : ""}${anchor.range}`),
      ...(unit.hidden ? ["[hidden sheet]"] : []),
      shown.length === 0
        ? "(no non-empty rows in this range)"
        : tableToMarkdown(sliced, [...headerRow, ...shown])
    ].join("\n"),
    ...(remaining.length > 0
      ? {
          next: `${request.file}#${sheetLabel ? `${sheetLabel}!` : ""}${firstLetter}${remaining[0]!.row}:${columnLetters(lastCol)}${Number.isFinite(bounds.lastRow) ? bounds.lastRow : remaining[remaining.length - 1]!.row}`
        }
      : {})
  };
  return window;
}

/**
 * The ref that goes on with `rest`, the selected units a window did not show.
 * A run of numbered units is named as one range, so each read fills its window
 * and announces what is left of the run.
 */
function restRef(artifact: DocumentArtifact, rest: DocumentUnit[]): string | undefined {
  const kind = numberedUnitKind(artifact);
  const end = rest.findIndex((unit) => unit.kind !== kind);
  const run = end < 0 ? rest : rest.slice(0, end);
  if (run.length > 1) {
    const from = run[0]!.index;
    const to = run[run.length - 1]!.index;
    const named = artifact.units.filter((u) => u.kind === kind && u.index >= from && u.index <= to);
    if (named.length === run.length) return formatRefAnchor({ kind: "page", from, to });
  }
  return rest[0]?.ref;
}

/**
 * Where the document goes on after `last` when no range reaches there: the next
 * sheet, or a unit of another kind.
 */
function followingRef(artifact: DocumentArtifact, last: DocumentUnit): string | undefined {
  const following = artifact.units
    .slice(artifact.units.indexOf(last) + 1)
    .find((unit) => unit.kind !== "sheet" || unit.tables?.length);
  if (!following || (following.kind === last.kind && following.kind !== "sheet")) return undefined;
  return following.ref;
}

/** A range read that reached the end of its sheet goes on with what follows the sheet. */
function sheetRangeWindow(
  artifact: DocumentArtifact,
  request: DocumentWindowRequest,
  anchor: Extract<RefAnchor, { kind: "range" }>
): DocumentWindow {
  const window = readSheetWindow(artifact, request, anchor);
  if (window.next) return window;
  const unit = artifact.units.find(
    (u) =>
      u.kind === "sheet" && u.tables?.length && (!anchor.sheet || sheetNameMatches(u, anchor.sheet))
  );
  const lastRow = unit?.tables?.[0]?.rows.at(-1)?.row;
  const bounds = parseRangeBounds(anchor.range);
  if (!unit || !bounds || (lastRow !== undefined && bounds.lastRow < lastRow)) return window;
  const ref = followingRef(artifact, unit);
  return ref ? { ...window, next: `${request.file}#${ref}` } : window;
}

function unitsWindow(
  artifact: DocumentArtifact,
  request: DocumentWindowRequest,
  units: DocumentUnit[],
  what: string
): DocumentWindow {
  const maxChars = request.maxChars ?? scaleToolBudget(DOCUMENT_WINDOW_CHARS);
  const parts: string[] = [];
  let used = 0;
  let rest: DocumentUnit[] = [];
  for (let i = 0; i < units.length; i++) {
    const unit = units[i]!;
    const block = formatDocumentUnit(unit);
    const cost = latinEquivalentLength(block);
    if (used > 0 && used + cost > maxChars) {
      rest = units.slice(i);
      break;
    }
    if (cost > maxChars && unit.kind === "sheet" && unit.tables?.[0]) {
      const table = unit.tables[0];
      const sheetWindow = readSheetWindow(artifact, request, {
        kind: "range",
        ...(table.sheet ? { sheet: table.sheet } : {}),
        range: table.range ?? "A1"
      });
      parts.push(sheetWindow.text);
      if (sheetWindow.next) return { text: parts.join("\n\n"), next: sheetWindow.next };
      used += latinEquivalentLength(sheetWindow.text);
      continue;
    }
    if (cost > maxChars) {
      const cut = latinEquivalentCutIndex(block, maxChars);
      parts.push(`${block.slice(0, cut)}\n[… unit cut at ${maxChars} chars]`);
      const lineOffset = artifact.text
        .slice(0, artifact.text.indexOf(block) + cut)
        .split("\n").length;
      return {
        text: [header(artifact, request.file, what), ...parts].join("\n\n"),
        next: `${request.file}#offset=${lineOffset}`
      };
    }
    parts.push(block);
    used += cost;
  }
  const last = units[units.length - 1];
  const ref = rest.length
    ? restRef(artifact, rest)
    : request.anchor && last
      ? followingRef(artifact, last)
      : undefined;
  return {
    text: [header(artifact, request.file, what), ...parts].join("\n\n"),
    ...(ref ? { next: `${request.file}#${ref}` } : {})
  };
}

function lineWindow(artifact: DocumentArtifact, request: DocumentWindowRequest): DocumentWindow {
  const lines = artifact.text.split("\n");
  const offset = Math.max(1, Math.floor(request.offset ?? 1));
  const limit = Math.max(
    1,
    Math.min(2000, Math.floor(request.limit ?? scaleToolBudget(TEXT_WINDOW_LINES)))
  );
  const maxChars = request.maxChars ?? scaleToolBudget(DOCUMENT_WINDOW_CHARS);
  const out: string[] = [];
  let used = 0;
  let line = offset;
  for (; line < offset + limit && line <= lines.length; line++) {
    const text = lines[line - 1]!;
    const cost = latinEquivalentLength(text);
    if (used + cost > maxChars && out.length > 0) break;
    out.push(text);
    used += cost + 1;
  }
  return {
    text: [
      header(artifact, request.file, `lines ${offset}–${line - 1} of ${lines.length}`),
      out.join("\n")
    ].join("\n"),
    ...(line <= lines.length ? { next: `${request.file}#offset=${line}` } : {})
  };
}

function tableWindow(
  artifact: DocumentArtifact,
  request: DocumentWindowRequest,
  index: number
): DocumentWindow {
  for (const unit of artifact.units) {
    const table = unit.tables?.find((t) => t.index === index && t.sheet === undefined);
    if (!table) continue;
    const where = unit.ref ? ` (in #${unit.ref})` : "";
    return {
      text: `${header(artifact, request.file, `table=${index}${where}`)}\n${tableToMarkdown(table)}`
    };
  }
  const count = artifact.units.reduce(
    (n, unit) => n + (unit.tables?.filter((t) => t.sheet === undefined).length ?? 0),
    0
  );
  return { text: `Error: ${request.file} has no table ${index} (${count} table(s) found).` };
}

/**
 * What a page number counts in this document: pages, else its slides or
 * sections — "page 7" of a deck is slide 7, whatever word named it.
 */
function numberedUnitKind(artifact: DocumentArtifact): string {
  if (artifact.units.some((unit) => unit.kind === "page")) return "page";
  return (
    artifact.units.find((unit) => unit.kind === "slide" || unit.kind === "section")?.kind ?? "page"
  );
}

/** The units an anchor names (pages of a range, a slide, a section, a sheet range); all units without one. */
export function unitsForAnchor(
  artifact: DocumentArtifact,
  anchor: RefAnchor | null
): DocumentUnit[] {
  if (!anchor) return artifact.units;
  if (anchor.kind === "page") {
    const kind = numberedUnitKind(artifact);
    return artifact.units.filter(
      (unit) => unit.kind === kind && unit.index >= anchor.from && unit.index <= anchor.to
    );
  }
  const wanted = formatRefAnchor(anchor);
  return artifact.units.filter((unit) => unit.ref === wanted);
}

/** One window of a document for `workspace_read`. */
export function readDocumentWindow(
  artifact: DocumentArtifact,
  request: DocumentWindowRequest
): string {
  const anchor = request.anchor ?? null;
  if (anchor) {
    switch (anchor.kind) {
      case "range":
        return continuation(sheetRangeWindow(artifact, request, anchor));
      case "page":
      case "slide":
      case "section": {
        const kind =
          anchor.kind === "page"
            ? numberedUnitKind(artifact)
            : anchor.kind === "slide"
              ? "slide"
              : "section";
        const from = anchor.kind === "page" ? anchor.from : anchor.index;
        const to = anchor.kind === "page" ? anchor.to : anchor.index;
        const units = artifact.units.filter(
          (unit) =>
            unit.index >= from &&
            unit.index <= to &&
            (unit.kind === kind || (kind === "section" && unit.kind === "body"))
        );
        if (units.length === 0) {
          const available = artifact.units.filter((u) => u.kind === kind).map((u) => u.index);
          return `Error: ${request.file} has no ${kind} ${from === to ? from : `${from}–${to}`} with text${available.length ? ` (${kind}s with text: ${available.slice(0, 20).join(", ")}${available.length > 20 ? ", …" : ""})` : ""}.`;
        }
        return continuation(unitsWindow(artifact, request, units, formatRefAnchor(anchor)));
      }
      case "table":
        return continuation(tableWindow(artifact, request, anchor.index));
      case "offset":
        return continuation(lineWindow(artifact, { ...request, offset: anchor.line }));
      case "time": {
        // The transcript section that covers the moment (sections start at their ref time).
        const timed = artifact.units
          .map((unit) => ({
            unit,
            start:
              parseRefAnchor(unit.ref ?? "")?.kind === "time"
                ? (parseRefAnchor(unit.ref!) as { seconds: number }).seconds
                : null
          }))
          .filter((entry): entry is { unit: DocumentUnit; start: number } => entry.start !== null);
        const hit = timed.filter((entry) => entry.start <= anchor.seconds).pop() ?? timed[0];
        if (!hit)
          return `Error: ${request.file} has no timestamps (t= refs apply to audio and video transcripts).`;
        return continuation(unitsWindow(artifact, request, [hit.unit], formatRefAnchor(anchor)));
      }
      case "message": {
        // `msg=N` is the message with its attachments; `msg=N&att=M` one attachment.
        const exact = formatRefAnchor(anchor);
        const units = artifact.units.filter((unit) =>
          anchor.attachment
            ? unit.ref === exact
            : unit.ref === exact || unit.ref?.startsWith(`${exact}&att=`)
        );
        if (units.length === 0) {
          const messages = artifact.units.filter((u) => /^msg=\d+$/.test(u.ref ?? "")).length;
          return `Error: ${request.file} has no ${exact}${messages ? ` (messages: ${messages})` : ""}${anchor.attachment ? " — the attachment may be unreadable or not a document" : ""}.`;
        }
        return continuation(unitsWindow(artifact, request, units, exact));
      }
      default:
        return `Error: this ref does not apply to ${request.file}.`;
    }
  }
  if (request.offset !== undefined || request.limit !== undefined) {
    return continuation(lineWindow(artifact, request));
  }
  const selected = request.unitIndexes?.length
    ? artifact.units.filter((unit) => request.unitIndexes!.includes(unit.index))
    : artifact.units;
  const what = request.unitIndexes?.length
    ? `units ${request.unitIndexes.join(",")}`
    : "whole document";
  return continuation(unitsWindow(artifact, request, selected, what));
}
