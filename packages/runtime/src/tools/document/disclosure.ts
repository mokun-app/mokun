/**
 * Progressive disclosure for attached documents — tuned for local MoE models
 * (Qwen 3.x 35B-A3B class). Goal matches ChatGPT: attach → model can read it.
 * Short/medium docs are fully inlined; only very large ones get outline + fetch.
 *
 * Inline-vs-outline thresholds are FRACTIONS of the live context window
 * (maxPromptTokens flows in from the send composer) — never absolute constants:
 * 10k tokens are a footnote on a 200k window but a third of a 32k one. Callers
 * without a live budget resolve against the core default window
 * (`resolveDisclosureBudgets`).
 */

import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import { countTokens, truncateToTokenLimit } from "../../utils/tokenizer.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";
import { tableToMarkdown } from "./table-render.js";
import type { DocumentArtifact, DocumentDisclosure, DocumentUnit } from "./types.js";

/** Tabular previews show at most this many leading sheets / record units (shape only). */
export const DOCUMENT_DISCLOSURE_PREVIEW_UNITS = 4; // @provenance cap

/**
 * Tabular data files are analysis INPUTS, not prose context: inlining their
 * rows burns the context window (a 332 KB bank CSV is ~95k tokens — 80 % of a
 * 120k budget) before any tool runs, and the analysis sandbox re-reads the
 * file natively anyway. DOC_CONTEXT therefore carries the path + shape, and
 * `run_analysis` is the reader — the file never floods the window. The
 * shape-only cap is `resolveDisclosureBudgets(...).tabularInlineLimit`.
 */

/**
 * Shape sniff for "this is a rows-of-records dataset" — deliberately mirrors
 * run_analysis's own loader semantics (root array of objects promotes to
 * rows; a root object is a document/payload, not a table). One definition of
 * tabular shared by both planes: JSON/JSONL datasets get the same
 * outline + preview + run_analysis treatment as spreadsheets, while configs
 * (root object), small tables, and prose stay fully inlined.
 */
export function looksLikeTabularDataset(artifact: {
  kind: DocumentArtifact["kind"];
  filename: string;
  units: Array<{ text: string }>;
}): boolean {
  if (artifact.kind === "spreadsheet") return true;
  const name = artifact.filename.toLowerCase();
  if (/\.(?:jsonl|ndjson)$/.test(name)) return true;
  if (!/\.(?:json)$/.test(name)) return false;
  const text = artifact.units[0]?.text?.trim() ?? "";
  if (!text.startsWith("[")) return false;
  // Root array whose first element is an object (records), not scalars.
  return /^\[\s*\{/.test(text);
}

function unitHeading(unit: DocumentUnit): string {
  const label =
    unit.kind === "slide"
      ? "Slide"
      : unit.kind === "page"
        ? "Page"
        : unit.kind === "sheet"
          ? "Sheet"
          : unit.kind === "section"
            ? "Section"
            : "Part";
  const title = unit.title?.trim() ? `: ${unit.title.trim()}` : "";
  const marks = [unit.hidden ? "hidden" : "", unit.ocr ? "OCR" : "", unit.partial ? "partial" : ""]
    .filter(Boolean)
    .join(", ");
  // One bracketed line, never a Markdown heading: the file's own headings read `## Title`, and a model
  // that takes this label for document text edits a phrase the file does not contain.
  const ref = unit.ref ? ` · #${unit.ref}` : "";
  return `[${label} ${unit.index}${title}${marks ? ` (${marks})` : ""}${ref}]`;
}

export function formatDocumentUnit(unit: DocumentUnit): string {
  const body = unit.text.trim();
  if (!body) return unitHeading(unit);
  return `${unitHeading(unit)}\n\n${body}`;
}

export function joinDocumentUnits(units: DocumentUnit[]): string {
  return units.map(formatDocumentUnit).filter(Boolean).join("\n\n");
}

export function buildDocumentOutline(
  artifact: DocumentArtifact,
  options: { refs?: boolean } = {}
): string {
  const lines = [
    `# ${artifact.filename}`,
    `kind: ${artifact.kind} · units: ${artifact.units.length}` +
      (artifact.visionCapable ? " · vision: available" : "")
  ];
  for (const unit of artifact.units) {
    const title = unit.title?.trim() || "(untitled)";
    const chars = unit.text.length;
    const ref = options.refs && unit.ref ? `  [#${unit.ref}]` : "";
    lines.push(`- ${unit.kind} ${unit.index}: ${title} (${chars} chars)${ref}`);
  }
  return lines.join("\n");
}

/**
 * Leading units that fit `budget` after the outline — as many as fit, so a
 * large window (hosted frontier) sees more of the file inline and a small one
 * (local 3B-active MoE) still gets the outline plus what fits.
 */
function leadingUnitsWithinBudget(
  outline: string,
  units: DocumentUnit[],
  budget: number,
  maxUnits = Number.POSITIVE_INFINITY
): { text: string; disclosedUnitCount: number } {
  let text = outline;
  let used = countTokens(outline);
  let disclosedUnitCount = 0;
  for (const unit of units) {
    if (disclosedUnitCount >= maxUnits) break;
    const block = formatDocumentUnit(unit);
    const cost = countTokens(block) + 2;
    if (used + cost > budget) break;
    text = `${text}\n\n${block}`;
    used += cost;
    disclosedUnitCount += 1;
  }
  if (disclosedUnitCount === 0 && used > budget) {
    return { text: truncateToTokenLimit(outline, budget), disclosedUnitCount: 0 };
  }
  return { text, disclosedUnitCount };
}

/** Leading rows a sheet head starts from before it shrinks to its share of the budget. */
const TABULAR_HEAD_ROWS = 12;

/**
 * Head of a table too large to disclose whole: the outline (every sheet's
 * name and size) plus, for the leading sheets, the addressed heading and the
 * first rows (title + header + data) — as many as fit `tokenBudget`. The
 * leading-units preview shows nothing of a sheet that does not fit whole; a
 * consumer that redirects a bulk read still owes the model the columns and
 * cell refs it needs to act.
 */
export function discloseTabularHead(
  artifact: DocumentArtifact,
  tokenBudget: number = resolveDisclosureBudgets().tabularInlineLimit
): string {
  const outline = buildDocumentOutline(artifact);
  const parts = [outline];
  let used = countTokens(outline);
  const sheets = artifact.units
    .filter((unit) => (unit.tables?.[0]?.rows.length ?? 0) > 0)
    .slice(0, DOCUMENT_DISCLOSURE_PREVIEW_UNITS);
  for (const [position, unit] of sheets.entries()) {
    const share = Math.floor((tokenBudget - used) / (sheets.length - position));
    if (share <= 0) break;
    const table = unit.tables![0]!;
    const heading = formatDocumentUnit({ ...unit, text: "" });
    let rows = table.rows.slice(0, TABULAR_HEAD_ROWS);
    let block = `${heading}\n\n${tableToMarkdown(table, rows)}`;
    while (rows.length > 1 && countTokens(block) > share) {
      rows = rows.slice(0, Math.max(1, Math.floor(rows.length * 0.75)));
      block = `${heading}\n\n${tableToMarkdown(table, rows)}`;
    }
    const cost = countTokens(block) + 2;
    if (cost > share) break;
    const more = table.rows.length - rows.length;
    parts.push(more > 0 ? `${block}\n(${more} more non-empty row(s))` : block);
    used += cost;
  }
  return parts.join("\n\n");
}

/**
 * Decide what to inject into DOC_CONTEXT.
 * Short docs → full text; otherwise outline + preview units (the attachment
 * manifest tells the model how to read the rest).
 */
export function discloseDocumentArtifact(
  artifact: DocumentArtifact,
  options?: {
    tokenBudget?: number;
    /** Live-window-scaled inline-vs-outline threshold (falls back to the default window's). */
    inlineThreshold?: number;
    /** Live-window-scaled shape-only cap of a tabular attachment (falls back to the default window's). */
    tabularInlineLimit?: number;
  }
): DocumentDisclosure {
  const defaults = resolveDisclosureBudgets();
  const budget = options?.tokenBudget ?? defaults.budget;
  const inlineThreshold = options?.inlineThreshold ?? defaults.inlineThreshold;
  const tabularInlineLimit = options?.tabularInlineLimit ?? defaults.tabularInlineLimit;
  const full = artifact.text;
  const fullTokens = countTokens(full);

  // Tabular attachments (spreadsheets + JSON record datasets): outline +
  // leading preview, never the full row dump. Configs (root-object JSON) and
  // prose are not tabular and keep the plain inline path below.
  if (looksLikeTabularDataset(artifact)) {
    // Shape only: outline + the leading sheet(s)/records that fit the small
    // tabular cap. How to analyze it is the attachment manifest's job.
    const { text, disclosedUnitCount } = leadingUnitsWithinBudget(
      buildDocumentOutline(artifact),
      artifact.units,
      Math.min(budget, tabularInlineLimit),
      DOCUMENT_DISCLOSURE_PREVIEW_UNITS
    );
    return {
      text,
      disclosed: true,
      unitCount: artifact.units.length,
      disclosedUnitCount,
      kind: artifact.kind,
      visionCapable: artifact.visionCapable
    };
  }

  if (fullTokens <= inlineThreshold) {
    const truncated = fullTokens > budget;
    return {
      text: truncated ? truncateToTokenLimit(full, budget) : full,
      disclosed: truncated,
      unitCount: artifact.units.length,
      ...(!truncated ? { disclosedUnitCount: artifact.units.length } : {}),
      kind: artifact.kind,
      visionCapable: artifact.visionCapable
    };
  }

  const { text, disclosedUnitCount } = leadingUnitsWithinBudget(
    buildDocumentOutline(artifact),
    artifact.units,
    budget
  );
  return {
    text,
    disclosed: true,
    unitCount: artifact.units.length,
    disclosedUnitCount,
    kind: artifact.kind,
    visionCapable: artifact.visionCapable
  };
}

/**
 * Tokens a tabular attachment's shape-only preview may take at the default
 * window (the former absolute value, not measured); scaled to the live window
 * with the shared tool-budget scale and its 0.15–4× bounds.
 */
const TABULAR_INLINE_TOKENS_AT_DEFAULT_WINDOW = 1_500; // @provenance derived base at the default window; scaleToolBudget scales it to the live one

/**
 * Live-window scaling for attach disclosure: inline threshold, inject budget
 * and the tabular shape-only cap as fractions of the served window (inline
 * ≈ 6 %, inject ≈ 12 %, tabular ≈ 2.3 %), the core default window when none
 * is known.
 */
export function resolveDisclosureBudgets(maxPromptTokens?: number): {
  inlineThreshold: number;
  budget: number;
  tabularInlineLimit: number;
} {
  const live = Number.isFinite(maxPromptTokens) && (maxPromptTokens ?? 0) > 0;
  const window = Math.floor(live ? maxPromptTokens! : DEFAULT_MAX_CONTEXT_TOKENS);
  return {
    inlineThreshold: Math.max(2_000, Math.min(40_000, Math.floor(window * 0.06))),
    budget: Math.max(4_000, Math.min(60_000, Math.floor(window * 0.12))),
    tabularInlineLimit: scaleToolBudget(TABULAR_INLINE_TOKENS_AT_DEFAULT_WINDOW, window)
  };
}
