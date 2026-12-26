/**
 * Rows that cite their source, checked against it.
 *
 * Collected records ("one row per invoice line, mail or web offer, with where
 * it came from") are the step where a model re-types figures — a 17-PDF chat
 * wrote the same contracts five times and its two deliverables disagreed.
 * When a bound table carries a source column, every row's numbers are looked
 * up in the source it cites, across EN/DE spellings. Any source works:
 *
 * - a file the chat can read (`rechnung_3.pdf#p=1`, `export.xlsx`, a mail
 *   export, a scan) — the cited unit through the document plane;
 * - a URL or an identifier (mail id, ticket key, offer number) — what this
 *   conversation's tools returned for it, whichever tool that was (web,
 *   connector/MCP, reads): the whole result of a call that named it in its
 *   arguments, else the passage around it in a result that lists it.
 *
 * Report, never block: derived columns (per-user price, totals) are not in
 * the source by nature, OCR can misread digits, and the source column is
 * recognised by what resolves, not by its name. A source that resolves
 * nowhere is listed as unresolved, never counted against the row.
 */

import { evidenceValues, numberCandidates } from "../../agent/evidence/numeric-claims.js";
import { graphemeCutIndex } from "../../utils/text-segmentation.js";
import { splitAnalysisRef } from "../definitions/handlers/analysis-inputs.js";
import {
  tryResolveGrantedReadPath,
  type GrantPathContext
} from "../definitions/handlers/sandbox-roots.js";
import type { AnalysisCell, AnalysisTable } from "../run-analysis/run-analysis-tables.js";
import {
  currentObservedToolResults,
  type ObservedToolResult
} from "../../utils/tool-call-context.js";
import { extractDocumentArtifact } from "./extract-artifact.js";
import { unitsForAnchor } from "./read-window.js";
import type { RefAnchor } from "../../utils/document-ref.js";
import type { DocumentArtifact } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { escapeRegExp } from "../../utils/literal-string.js";
import { trimTrailing } from "../../utils/char-trim.js";

/** A cell that names a file, optionally with an anchor: `name.ext` or `name.ext#…`. */
export const FILE_REF_RE = /^[^\n]{1,240}?\.[A-Za-z][A-Za-z0-9]{1,5}(?:#[^\n]*)?$/;
export const URL_RE = /^https?:\/\/\S+$/i;
/**
 * An identifier: one token with letters AND digits (`AAMkAD3f…`, `ABC-123`,
 * `PC-LICATL_5525-48905`). Host names, product names and dates never qualify,
 * so a "Site" or "Datum" column is not mistaken for the source column.
 */
const IDENTIFIER_RE = /^(?=[^\s]*\p{L})(?=[^\s]*\d)[^\s]{4,200}$/u;
const NUMERIC_TEXT_RE = /^[-+]?[\d.,\u00a0\u202f ]*\d[\d.,\u00a0\u202f ]*$/;
const MAX_REPORTED_ROWS = 8; // @provenance cap
/** Passage around an identifier inside a result that lists many records. */
const PASSAGE_CHARS = 1500;

export interface RowSourceCheck {
  /** Header of the column holding the sources. */
  column: string;
  /** Rows whose source resolved and that carry figures. */
  checked: number;
  /** Of those, rows with at least one figure found in the cited source. */
  backed: number;
  /** Rows none of whose figures appear in the cited source (first few). */
  unbacked: Array<{ row: number; source: string; figures: string[] }>;
  /** Sources that resolved neither to a readable file nor to a tool result of this chat (first few). */
  unresolved?: string[];
}

type SourceText = { text: string } | null;

/** The token as a whole token: `doc_1` must not match inside `doc_10`. */
function tokenPattern(token: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(token)}(?![\\p{L}\\p{N}_])`, "u");
}

function unitText(artifact: DocumentArtifact, anchor: RefAnchor | null): string {
  const units = unitsForAnchor(artifact, anchor);
  return anchor && units.length > 0 ? units.map((unit) => unit.text).join("\n") : artifact.text;
}

/** What this conversation's tools returned for a URL or identifier. */
function observedText(token: string, observed: readonly ObservedToolResult[]): string | null {
  const keys = URL_RE.test(token) ? [token, trimTrailing(token, "/#?")] : [token];
  const patterns = [...new Set(keys)].filter(Boolean).map(tokenPattern);
  const parts: string[] = [];
  for (const result of observed) {
    if (patterns.some((pattern) => pattern.test(result.args))) {
      parts.push(result.content);
      continue;
    }
    for (const pattern of patterns) {
      const at = result.content.search(pattern);
      if (at >= 0) {
        const from = graphemeCutIndex(result.content, Math.max(0, at - PASSAGE_CHARS));
        parts.push(
          result.content.slice(from, graphemeCutIndex(result.content, at + PASSAGE_CHARS))
        );
        break;
      }
    }
  }
  return parts.length > 0 ? parts.join("\n") : null;
}

class SourceResolver {
  private readonly cache = new Map<string, Promise<SourceText>>();
  private observed: readonly ObservedToolResult[] | undefined;

  constructor(private readonly ctx: GrantPathContext) {}

  /** A cell that has the shape of a source at all (file ref, URL or identifier). */
  static isCandidate(cell: string): boolean {
    return FILE_REF_RE.test(cell) || URL_RE.test(cell) || IDENTIFIER_RE.test(cell);
  }

  resolve(ref: string): Promise<SourceText> {
    let pending = this.cache.get(ref);
    if (!pending) {
      pending = this.load(ref);
      this.cache.set(ref, pending);
    }
    return pending;
  }

  private async load(ref: string): Promise<SourceText> {
    if (!URL_RE.test(ref) && FILE_REF_RE.test(ref)) {
      // A file-shaped ref is a file or nothing: `team.atlassian.net` has the
      // shape too, and must not resolve through a page that mentions it.
      const { file, anchor } = splitAnalysisRef(ref, this.ctx);
      const abs = tryResolveGrantedReadPath(file, this.ctx, { mustExist: true });
      if (!abs) return null;
      try {
        return { text: unitText(await extractDocumentArtifact(abs), anchor) };
      } catch (error) {
        noteSuppressedError("row-source-check.load", error, "probe");
        return null;
      }
    }
    // URLs and identifiers: what this conversation's tools returned for them.
    this.observed ??= currentObservedToolResults();
    const text = observedText(ref, this.observed);
    return text === null ? null : { text };
  }
}

/** The column whose cells resolve to the most sources — not the one whose name says "source". */
async function sourceColumn(table: AnalysisTable, resolver: SourceResolver): Promise<number> {
  let best = -1;
  let bestHits = 0;
  for (const [index] of table.columns.entries()) {
    const refs = [
      ...new Set(
        table.rows
          .map((row) => cellRef(row[index]))
          .filter((cell) => SourceResolver.isCandidate(cell))
      )
    ];
    let hits = 0;
    for (const ref of refs) if (await resolver.resolve(ref)) hits += 1;
    if (hits > bestHits) {
      best = index;
      bestHits = hits;
    }
  }
  return best;
}

function cellRef(cell: AnalysisCell | undefined): string {
  return typeof cell === "string" ? cell.trim() : "";
}

/** Figures of a row worth looking up: numbers and numeric text, never years or tiny counts. */
function rowFigures(
  row: readonly AnalysisCell[],
  skip: number
): Array<{ raw: string; values: string[] }> {
  const out: Array<{ raw: string; values: string[] }> = [];
  row.forEach((cell, index) => {
    if (index === skip) return;
    const raw =
      typeof cell === "number"
        ? cell
        : typeof cell === "string" && NUMERIC_TEXT_RE.test(cell.trim())
          ? cell.trim()
          : null;
    if (raw === null) return;
    const values = numberCandidates(raw);
    const magnitude = Math.max(0, ...values.map((value) => Math.abs(Number(value))));
    const year = Number.isInteger(Number(raw)) && magnitude >= 1900 && magnitude <= 2100;
    if (values.length === 0 || year || magnitude < 10) return;
    out.push({ raw: String(raw), values });
  });
  return out;
}

export async function checkRowSources(
  table: AnalysisTable,
  ctx: GrantPathContext
): Promise<RowSourceCheck | null> {
  const resolver = new SourceResolver(ctx);
  const column = await sourceColumn(table, resolver);
  if (column < 0) return null;
  const evidence = new Map<string, Set<string>>();
  const result: RowSourceCheck = {
    column: table.columns[column]!,
    checked: 0,
    backed: 0,
    unbacked: []
  };
  const unresolved = new Set<string>();
  for (const [index, row] of table.rows.entries()) {
    const ref = cellRef(row[column]);
    if (!ref) continue;
    const figures = rowFigures(row, column);
    if (figures.length === 0) continue;
    const source = await resolver.resolve(ref);
    if (!source) {
      unresolved.add(ref);
      continue;
    }
    if (!evidence.has(ref)) evidence.set(ref, evidenceValues([source.text]));
    const values = evidence.get(ref)!;
    result.checked += 1;
    if (figures.some((figure) => figure.values.some((value) => values.has(value)))) {
      result.backed += 1;
    } else if (result.unbacked.length < MAX_REPORTED_ROWS) {
      result.unbacked.push({
        row: index + 1,
        source: ref,
        figures: figures.slice(0, 4).map((figure) => figure.raw)
      });
    }
  }
  if (unresolved.size > 0) result.unresolved = [...unresolved].slice(0, 5);
  return result.checked > 0 || unresolved.size > 0 ? result : null;
}

/** One line for a tool result: how many rows the cited sources back, and which do not. */
export function formatRowSourceCheck(check: RowSourceCheck): string {
  const parts = [
    `${check.backed}/${check.checked} rows: a figure appears in the source cited in "${check.column}".`
  ];
  if (check.unbacked.length > 0) {
    parts.push(
      `No figure found in the cited source for row(s) ${check.unbacked
        .map((entry) => `${entry.row} (${entry.source}: ${entry.figures.join(", ")})`)
        .join("; ")} — re-read those sources before presenting the figures as read.`
    );
  }
  if (check.unresolved?.length) {
    parts.push(
      `Sources not found among the readable files or this chat's tool results: ${check.unresolved.join(", ")}.`
    );
  }
  return parts.join(" ");
}
