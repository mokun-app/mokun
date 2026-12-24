/**
 * Lexical search INSIDE documents for `workspace_search`. ripgrep sees text files only; office/PDF content comes from
 * the document plane's artifact cache. Every hit carries its `ref`, so the
 * model copies it straight into `workspace_read`:
 *
 *   Lizenzen.xlsx#Kosten!A5:F5  Posten: Lizenzkosten · 2024: 12,500.00 € · 2025: 13,800.00 €
 *   Bericht.pdf#p=1  | Lizenzen | 12.500 | 13.800 |
 *
 * Numbers match across spellings: "13800", "13.800" and "13,800.00 €" are
 * the same value (the raw cell value travels with the table sidecar).
 * Extraction on demand is text-layer only (no OCR) and time-bounded; a fully
 * extracted (OCR'd) artifact from the indexer is used when cached.
 */

import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { runInNewContext } from "node:vm";

import { settleExecFailure } from "../../platform/learned-exec.js";
import { resolveTool, toolExecEnv } from "../../utils/bundled-tools.js";
import { startLearnedDeadline } from "../../utils/learned-deadline.js";
import { numericCore, truncateWithin } from "../../utils/text-utils.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { peekDocumentArtifact } from "../document/artifact-cache.js";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import type { DocumentArtifact, DocumentTable, DocumentTableRow } from "../document/types.js";
import { RG_DEADLINES, rgIgnorePatterns, type RgIgnoreProfile } from "../ripgrep.js";
import { EMAIL_EXTENSIONS } from "../document/formats/email.js";

const execFileAsync = promisify(execFile);

const SEARCHABLE_DOCUMENT_EXTENSIONS = [
  "pdf",
  "docx",
  "xlsx",
  "pptx",
  "xls",
  "ods",
  "odt",
  "odp",
  "rtf",
  "epub",
  "doc",
  "ppt",
  ...EMAIL_EXTENSIONS
];
export const SEARCHABLE_DOCUMENT_GLOB = `*.{${SEARCHABLE_DOCUMENT_EXTENSIONS.join(",")}}`;
const MAX_DOCUMENT_FILES = 400; // @provenance cap
const DEFAULT_TIME_BUDGET_MS = 8_000;
const HIT_TEXT_CHARS = 220;
/**
 * Unreadable documents named in the notice; the rest are counted.
 * @provenance design
 */
const UNREADABLE_NAMED = 5;
/**
 * One regex run over one document's text; a backtracking pattern is cut here.
 * @provenance cap
 */
const REGEX_BUDGET_PER_DOCUMENT_MS = 1_500;

export interface DocumentSearchOptions {
  query: string;
  regex?: boolean;
  caseSensitive?: boolean;
  maxMatches: number;
  include?: string[];
  exclude?: string[];
  ignoreProfile?: RgIgnoreProfile;
  /** Model-facing path for an absolute file (same spelling workspace_read accepts). */
  displayPath: (absPath: string) => string;
}

export interface DocumentSearchResult {
  hits: string[];
  /** Absolute file + anchor + text per hit — GUI citation sources. */
  sources: Array<{ absPath: string; anchor: string; text: string }>;
  /** Documents whose content was searched. */
  searched: number;
  /** Documents skipped for time (still to be indexed). */
  skipped: number;
  capped: boolean;
  /** Why the document lane did not (fully) run — shown to the model, never dropped. */
  notice?: string;
}

/** Numeric interpretations of a query ("13.800" → 13800 or 13.8). Empty for non-numbers. */
export function numericCandidates(query: string): number[] {
  const core = numericCore(query)?.text;
  if (!core) return [];
  const out = new Set<number>();
  const en = Number(core.replace(/,/g, ""));
  if (Number.isFinite(en)) out.add(en);
  const de = Number(core.replace(/\./g, "").replace(",", "."));
  if (Number.isFinite(de)) out.add(de);
  return [...out];
}

type Matcher = (text: string, raw?: unknown[], cells?: string[]) => boolean;

/**
 * The query as a JS RegExp. rg's dialect has constructs JS lacks: leading inline
 * flags `(?ims)`, named groups `(?P<n>…)`, `\A` / `\z`; those are translated.
 * Anything else that JS rejects is reported, not thrown.
 */
function compileRegex(query: string, ignoreCase: boolean): { pattern: RegExp } | { error: string } {
  let source = query;
  let flags = ignoreCase ? "i" : "";
  const inline = /^\(\?([ims]+)\)/.exec(source);
  if (inline) {
    source = source.slice(inline[0].length);
    for (const flag of inline[1]!) if (!flags.includes(flag)) flags += flag;
  }
  source = source
    .replace(/\(\?P</g, "(?<")
    .replace(/\\A/g, "(?<![\\s\\S])")
    .replace(/\\z/g, "(?![\\s\\S])");
  let failure = "";
  // Unicode mode first (\p{L} works like in rg), plain mode for patterns it rejects.
  for (const mode of ["u", ""]) {
    try {
      return { pattern: new RegExp(source, flags + mode) };
    } catch (error) {
      failure ||= unknownErrorMessage(error);
    }
  }
  return { error: failure };
}

function buildMatcher(options: DocumentSearchOptions): Matcher | { error: string } {
  // NFC on both sides: a macOS file name or a PDF text layer often spells
  // "é" / "が" decomposed, and the typed query composed.
  const query = options.query.normalize("NFC");
  const numbers = options.regex ? [] : numericCandidates(query);
  const smartSensitive = options.caseSensitive ?? /\p{Lu}/u.test(query);
  let pattern: RegExp | null = null;
  if (options.regex) {
    const compiled = compileRegex(query, !smartSensitive);
    if ("error" in compiled) return compiled;
    pattern = compiled.pattern;
  }
  const needle = smartSensitive ? query : query.toLowerCase();
  const sameNumber = (value: number) => numbers.some((n) => Math.abs(value - n) < 1e-9);
  return (rawText, raw, cells) => {
    const text = rawText.normalize("NFC");
    if (
      pattern ? pattern.test(text) : (smartSensitive ? text : text.toLowerCase()).includes(needle)
    ) {
      return true;
    }
    if (numbers.length === 0) return false;
    if ((raw ?? []).some((value) => typeof value === "number" && sameNumber(value))) return true;
    // Tables without raw values (PDF / docx / slides): read the display cells as numbers.
    return (cells ?? []).some((cell) => numericCandidates(cell).some(sameNumber));
  };
}

/** Run `work` under a wall-clock cut: a catastrophically backtracking regex cannot freeze the loop. */
function withinBudget<T>(work: () => T, budgetMs: number): { value: T } | { timedOut: true } {
  try {
    return { value: runInNewContext("work()", { work }, { timeout: budgetMs }) as T };
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_SCRIPT_EXECUTION_TIMEOUT") {
      return { timedOut: true };
    }
    throw error;
  }
}

function rowLine(table: DocumentTable, row: DocumentTableRow): string {
  const labels = table.headers ?? [];
  const parts = row.cells
    .map((cell, i) => {
      if (!cell?.trim()) return "";
      const label = labels[i]?.trim();
      return label && row.row !== table.headerRow ? `${label}: ${cell.trim()}` : cell.trim();
    })
    .filter(Boolean);
  return parts.join(" · ");
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return truncateWithin(flat, HIT_TEXT_CHARS);
}

/** Hits inside one artifact, each `file#ref  text`. */
export function searchArtifact(
  artifact: DocumentArtifact,
  file: string,
  matches: (text: string, raw?: unknown[], cells?: string[]) => boolean,
  limit: number
): string[] {
  const hits: string[] = [];
  for (const unit of artifact.units) {
    if (hits.length >= limit) break;
    const tables = unit.tables ?? [];
    for (const table of tables) {
      for (const row of table.rows) {
        if (hits.length >= limit) break;
        if (!matches(row.cells.join(" | "), row.raw, row.cells)) continue;
        // Sheets/CSV rows are cell-addressed; page/slide/section tables point at their unit.
        const addressed = table.sheet !== undefined || Boolean(table.range);
        const ref = addressed ? row.ref : (unit.ref ?? row.ref);
        const suffix = addressed ? "" : ` (table=${table.index})`;
        hits.push(`${file}#${ref}  ${clip(rowLine(table, row))}${suffix}`);
      }
    }
    if (!unit.ref) continue;
    for (const line of unit.text.split("\n")) {
      if (hits.length >= limit) break;
      const trimmed = line.trim();
      // Table rows were matched above with their addresses; skip their markdown twin.
      if (!trimmed || (tables.length > 0 && trimmed.startsWith("|")) || trimmed.startsWith("["))
        continue;
      if (matches(trimmed)) hits.push(`${file}#${unit.ref}  ${clip(trimmed)}`);
    }
  }
  return hits;
}

/**
 * A listing is reused this long; writes through the tool executor drop it at once.
 * @provenance design
 */
const LISTING_TTL_MS = 3_000;
/**
 * Directory listings kept in the listing cache.
 * @provenance cap
 */
const MAX_CACHED_LISTINGS = 16;
const listingCache = new Map<string, { at: number; listing: DocumentListing }>();
let listingGeneration = 0;

/** Forget cached document listings — call after anything that may add or remove files. */
export function invalidateDocumentFileListings(): void {
  listingGeneration++;
  listingCache.clear();
}

function listingCacheKey(root: string, options: DocumentSearchOptions): string {
  return JSON.stringify([
    root,
    options.ignoreProfile,
    options.include ?? [],
    options.exclude ?? []
  ]);
}

interface DocumentListing {
  files: string[];
  /** Documents found, `files` being the first `MAX_DOCUMENT_FILES` of them by path. */
  total: number;
  /** Why the walk stopped early; `total` is then a lower bound. */
  incomplete?: string;
}

/** Documents under `root` (a directory or one file), ignore profile applied. */
async function listDocumentFiles(
  root: string,
  options: DocumentSearchOptions
): Promise<DocumentListing> {
  if (SEARCHABLE_DOCUMENT_EXTENSIONS.includes(path.extname(root).slice(1).toLowerCase()))
    return { files: [root], total: 1 };
  const key = listingCacheKey(root, options);
  const cached = listingCache.get(key);
  if (cached && Date.now() - cached.at < LISTING_TTL_MS) return cached.listing;
  const generation = listingGeneration;
  const listing = await walkDocumentFiles(root, options);
  // A walk that stopped early is not remembered; neither is one a write overtook.
  if (!listing.incomplete && generation === listingGeneration) {
    if (listingCache.size >= MAX_CACHED_LISTINGS) listingCache.clear();
    listingCache.set(key, { at: Date.now(), listing });
  }
  return listing;
}

/** The listed documents in path order, so a capped search reads the same ones each time. */
function toListing(root: string, stdout: string, incomplete?: string): DocumentListing {
  const all = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
  return {
    files: all.slice(0, MAX_DOCUMENT_FILES).map((rel) => path.join(root, rel)),
    total: all.length,
    ...(incomplete ? { incomplete } : {})
  };
}

async function walkDocumentFiles(
  root: string,
  options: DocumentSearchOptions
): Promise<DocumentListing> {
  // A plain file (a search scoped to `src/app.ts`) holds no documents to list;
  // spawning rg with it as cwd fails ENOTDIR.
  const isDirectory = await stat(root).then(
    (info) => info.isDirectory(),
    () => false
  );
  if (!isDirectory) return { files: [], total: 0 };
  // --iglob: `SCAN.PDF` and `Report.DOCX` are documents like their lowercase twins.
  const args = ["--files", "--color", "never", "--iglob", SEARCHABLE_DOCUMENT_GLOB];
  for (const pattern of rgIgnorePatterns(options.ignoreProfile)) args.push("-g", `!${pattern}`);
  for (const pattern of options.exclude ?? [])
    if (pattern.trim()) args.push("-g", `!${pattern.trim()}`);
  for (const pattern of options.include ?? []) if (pattern.trim()) args.push("-g", pattern.trim());
  const run = startLearnedDeadline(RG_DEADLINES.files);
  try {
    const { stdout } = await execFileAsync(resolveTool("rg"), args, {
      cwd: root,
      timeout: run.deadline.ms,
      maxBuffer: 2 * 1024 * 1024,
      env: toolExecEnv()
    });
    run.settle("ok");
    return toListing(root, stdout);
  } catch (error) {
    settleExecFailure(run, error);
    const err = error as { code?: number | string; stdout?: string };
    // rg exit 1 = no document found: a real, cacheable answer.
    if (err.code === 1) return { files: [], total: 0 };
    console.warn(`[workspace_search] document listing failed: ${unknownErrorMessage(error)}`);
    // Whole lines of what was listed before the cut.
    const partial = err.stdout ?? "";
    return toListing(
      root,
      partial.slice(0, partial.lastIndexOf("\n") + 1),
      "listing the documents stopped early"
    );
  }
}

/** What of the documents under the root this search never looked into. */
function coverageNotes(listing: DocumentListing, unreadable: readonly string[]): string[] {
  const notes: string[] = [];
  if (listing.total > listing.files.length) {
    notes.push(
      `only the first ${listing.files.length} of ${listing.total} documents were searched — narrow the path for the rest`
    );
  }
  if (listing.incomplete) notes.push(`document search incomplete: ${listing.incomplete}`);
  if (unreadable.length > 0) {
    const named = unreadable.slice(0, UNREADABLE_NAMED).join(", ");
    const more = unreadable.length > UNREADABLE_NAMED ? ", …" : "";
    notes.push(`${unreadable.length} document(s) could not be read: ${named}${more}`);
  }
  return notes;
}

export async function searchDocuments(
  root: string,
  options: DocumentSearchOptions
): Promise<DocumentSearchResult> {
  const matches = buildMatcher(options);
  if ("error" in matches) {
    return {
      hits: [],
      sources: [],
      searched: 0,
      skipped: 0,
      capped: false,
      notice: `document content not searched: the pattern is not valid regular-expression syntax for documents (${matches.error}) — simplify it or search without regex`
    };
  }
  const listing = await listDocumentFiles(root, options);
  const unreadable: string[] = [];
  const deadline = Date.now() + DEFAULT_TIME_BUDGET_MS;
  const hits: string[] = [];
  const sources: DocumentSearchResult["sources"] = [];
  let searched = 0;
  let skipped = 0;
  let notice: string | undefined;
  for (const file of listing.files) {
    if (hits.length >= options.maxMatches) break;
    // A fully indexed (OCR'd) artifact wins; otherwise text layers within the time budget.
    let artifact = await peekDocumentArtifact(file).catch((error: unknown) => {
      noteSuppressedError("workspace-document-search.searchDocuments", error, "probe");
      return null;
    });
    if (!artifact) {
      if (Date.now() > deadline) {
        skipped += 1;
        continue;
      }
      artifact = await extractDocumentArtifact(file, { variant: "text" }).catch(
        (error: unknown) => {
          noteSuppressedError("workspace-document-search.searchDocuments-2", error, "probe");
          return null;
        }
      );
    }
    if (!artifact || artifact.extractionOutcome === "unavailable") {
      unreadable.push(options.displayPath(file));
      continue;
    }
    const display = options.displayPath(file);
    const remaining = options.maxMatches - hits.length;
    const run = () => searchArtifact(artifact, display, matches, remaining);
    const outcome = options.regex
      ? withinBudget(run, REGEX_BUDGET_PER_DOCUMENT_MS)
      : { value: run() };
    if ("timedOut" in outcome) {
      notice = `document search stopped: the regex took longer than ${REGEX_BUDGET_PER_DOCUMENT_MS / 1000}s on ${display} — use a simpler pattern`;
      break;
    }
    searched += 1;
    const found = outcome.value;
    hits.push(...found);
    for (const hit of found) {
      const [ref = "", ...rest] = hit.slice(display.length + 1).split("  ");
      sources.push({ absPath: file, anchor: ref, text: rest.join("  ") });
    }
  }
  const notes = [...(notice ? [notice] : []), ...coverageNotes(listing, unreadable)];
  return {
    hits,
    sources,
    searched,
    skipped,
    capped: hits.length >= options.maxMatches,
    ...(notes.length > 0 ? { notice: notes.join("; ") } : {})
  };
}

/** The document section appended to a workspace_search body. */
export function formatDocumentSearchSection(result: DocumentSearchResult): string {
  const note = result.notice ? `[${result.notice}]` : "";
  if (result.hits.length === 0 && result.skipped === 0) return note;
  const lines = [
    `Document matches (${result.hits.length}${result.capped ? "+" : ""}; open one with workspace_read {"ref":"<file#ref>"}):`,
    ...result.hits
  ];
  if (result.skipped > 0) {
    lines.push(
      `(${result.skipped} document(s) not searched yet — still being indexed; narrow the path or use the semantic knowledge search)`
    );
  }
  if (note) lines.push(note);
  return lines.join("\n");
}
