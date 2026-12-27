/**
 * The expanded bodies of the web tools: one list record per page.
 *
 * A `web_search` result is read by structure only — a JSON array of rows (or
 * `{ results }`), a TOON table, or the sections of a fan-out
 * (`=== Results for query N: "…" ===`), each of which is one of those. A shape
 * that is none of them yields no body. `web_collect` and `download_file` list
 * the pages they captured or saved; `deep_research` lists its labelled sources
 * and what they say. A `web_fetch` row lists nothing: it shows its page text.
 * A web row without such a body lists the pages it is reading or cites.
 */

import path from "node:path";

import { parseJsonLenient } from "../dialect/json-repair.js";
import { progressHostLabel } from "../../display-catalog/tool-progress.js";
import { truncate, truncateWithin } from "../../utils/text-utils.js";
import { asRecord } from "../../utils/unknown-record.js";
import { extractWebCitations } from "./formatters/citations.js";
import { parseToonTables } from "./formatters/toon-formatters.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { StepDetail, StepDetailRecord } from "../../contracts/step-detail-types.js";
import type { MessageCitation } from "../../contracts/message-citation.js";
import type { ToolProgressPage } from "../../display-catalog/tool-progress.js";
import { detailList, MAX_LIST_RECORDS } from "./display-detail-list.js";

/** One hit's title or URL in the row. @provenance cap */
const MAX_HIT_CHARS = 160;

/** A cited page's excerpt under its title. @provenance cap */
const MAX_SNIPPET_CHARS = 280;

const SECTION_MARKER_RE = /^=== Results for query \d+:.*===$/m;

interface Hit {
  title: string;
  url: string;
}

/** The page's host for display; undefined when the URL is not an absolute one. */
function siteOf(url: string): string | undefined {
  const host = progressHostLabel(url);
  return host === url ? undefined : host;
}

function hitOf(row: unknown): Hit | undefined {
  const record = asRecord(row);
  if (!record) return undefined;
  const url = typeof record.url === "string" ? record.url.trim() : "";
  const title = typeof record.title === "string" ? record.title.replace(/\s+/g, " ").trim() : "";
  if (!url && !title) return undefined;
  return { title: title || url, url };
}

function jsonRows(text: string): unknown[] | undefined {
  if (!/^[{[]/.test(text)) return undefined;
  const parsed = parseJsonLenient(text, { extractFromProse: false, expectRoot: "container" });
  if (!parsed.ok) return undefined;
  const value: unknown = parsed.value;
  if (Array.isArray(value)) return value as unknown[];
  const results = asRecord(value)?.results;
  return Array.isArray(results) ? (results as unknown[]) : undefined;
}

/** The rows one body (a whole result, or one fan-out section) lists. */
function rowsOfBody(text: string): unknown[] {
  const rows = jsonRows(text);
  if (rows) return rows;
  return parseToonTables(text).flatMap((table) => table.rows);
}

function sectionBodies(body: string): string[] {
  if (!SECTION_MARKER_RE.test(body)) return [body];
  return body
    .split(SECTION_MARKER_RE)
    .map((section) => section.trim())
    .filter(Boolean);
}

function recordOfHit(hit: Hit): StepDetailRecord {
  const title = truncate(hit.title, MAX_HIT_CHARS, "…");
  if (!hit.url || hit.url === hit.title) return { title };
  const site = siteOf(hit.url);
  return { title, url: hit.url, ...(site ? { site } : {}) };
}

function hitsOf(body: string): Hit[] {
  return sectionBodies(body.trim())
    .flatMap(rowsOfBody)
    .map(hitOf)
    .filter((hit): hit is Hit => hit !== undefined);
}

/** How many hits a `web_search` result lists; 0 when no shape it knows is found. */
export function webSearchHitCount(body: string): number {
  return hitsOf(body).length;
}

/** The hits of a `web_search` result as a list; undefined when no shape it knows is found. */
export function webSearchDetail(body: string): StepDetail | undefined {
  const hits = hitsOf(body);
  if (hits.length === 0) return undefined;
  const records = hits.slice(0, MAX_LIST_RECORDS).map(recordOfHit);
  return { list: detailList(records, hits.length) };
}

/** One finding of a research run. @provenance cap */
const MAX_FINDING_CHARS = 140;
/** Findings a research row shows. @provenance cap */
const MAX_FINDINGS = 4;

interface Page {
  url: string;
  title?: string | undefined;
  error?: string | undefined;
  /** One page of a collection: its row also spells out the address. */
  collected?: boolean;
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.replace(/\s+/g, " ").trim() || undefined;
}

function field(key: "detail.url" | "detail.reason", value: string) {
  const labelPhrase = phrase(key);
  return {
    label: renderBasePhrase(labelPhrase),
    value: truncate(value, MAX_HIT_CHARS, "…"),
    labelPhrase
  };
}

function pageRecord(page: Page): StepDetailRecord {
  const site = siteOf(page.url);
  const fields = [
    ...(page.collected ? [field("detail.url", page.url)] : []),
    ...(page.error ? [field("detail.reason", page.error)] : [])
  ];
  return {
    title: truncate(page.title ?? page.url, MAX_HIT_CHARS, "…"),
    url: page.url,
    ...(site ? { site } : {}),
    ...(fields.length > 0 ? { fields } : {})
  };
}

/** The pages of one result: a collection's own list, else the file a download saved. */
function pagesOf(record: Record<string, unknown>): Page[] {
  if (Array.isArray(record.pages)) {
    return (record.pages as unknown[]).flatMap((row): Page[] => {
      const page = asRecord(row);
      const url = text(page?.url);
      const found = { title: text(page?.title), error: text(page?.error), collected: true };
      return url ? [{ url, ...found }] : [];
    });
  }
  const url = text(record.url);
  if (!url) return [];
  const saved = text(record.path);
  return [{ url, title: saved ? path.posix.basename(saved) : undefined }];
}

/** The tools whose row lists the pages they saved. */
export function listsPages(toolName: string): boolean {
  return toolName === "web_collect" || toolName === "download_file";
}

/**
 * `detail` with the pages of a collection or download listed; other tools
 * unchanged. A failed call lists only the pages its result itself reports.
 */
export function withPageRecords(
  input: { toolName: string; failed: boolean },
  record: Record<string, unknown> | null,
  detail: StepDetail | undefined
): StepDetail | undefined {
  if (!record || !listsPages(input.toolName)) return detail;
  if (input.failed && !Array.isArray(record.pages)) return detail;
  const pages = pagesOf(record);
  if (pages.length === 0) return detail;
  const records = pages.slice(0, MAX_LIST_RECORDS).map(pageRecord);
  return { ...detail, list: detailList(records, pages.length) };
}

const SOURCE_BLOCK_RE = /^### S\d+ · /;

/**
 * Trimmed finding lines after the "Key findings" header — the first line of
 * each per-source block (`### S1 · host`), or the leading lines of a block
 * without per-source labels.
 */
export function researchFindings(body: string): string[] {
  const marker = body.indexOf("Key findings");
  if (marker < 0) return [];
  const tail = body.slice(marker).split("\n").slice(1);
  const findings: string[] = [];
  let perSource = false;
  let blockTaken = false;
  for (const line of tail) {
    const trimmed = line.trim();
    if (SOURCE_BLOCK_RE.test(trimmed)) {
      perSource = true;
      blockTaken = false;
      continue;
    }
    if (!trimmed) {
      if (findings.length > 0 && !perSource) break;
      continue;
    }
    if (/^Full accumulated findings:/i.test(trimmed)) break;
    if (/^Now synthesize/i.test(trimmed)) break;
    if (/^Sources:/i.test(trimmed)) break;
    if (perSource && blockTaken) continue;
    blockTaken = true;
    findings.push(truncateWithin(trimmed, MAX_FINDING_CHARS));
    if (findings.length >= MAX_FINDINGS) break;
  }
  return findings;
}

/** A research run's sources and findings; undefined when the report names neither. */
export function researchDetail(body: string): StepDetail | undefined {
  const sources = extractWebCitations("deep_research", body);
  const findings = researchFindings(body);
  if (sources.length === 0 && findings.length === 0) return undefined;
  const records = sources.slice(0, MAX_LIST_RECORDS).map(pageRecord);
  return {
    ...(records.length > 0 ? { list: detailList(records, sources.length) } : {}),
    ...(findings.length > 0 ? { findings } : {})
  };
}

function firstPerUrl<T extends { url: string }>(pages: readonly T[]): T[] {
  return [...new Map(pages.map((page) => [page.url, page] as const).reverse()).values()].reverse();
}

/** The sources a web row cites, listed with their excerpts; undefined when it cites none. */
export function citedPagesDetail(
  citations: readonly MessageCitation[] | undefined
): StepDetail | undefined {
  if (!citations?.length) return undefined;
  const pages = firstPerUrl(citations);
  const records = pages.slice(0, MAX_LIST_RECORDS).map((source) => {
    const snippet = text(source.snippet);
    return {
      ...pageRecord({ url: source.url, title: text(source.title) }),
      ...(snippet ? { snippet: truncate(snippet, MAX_SNIPPET_CHARS, "…") } : {})
    };
  });
  return { list: detailList(records, pages.length) };
}

/**
 * The running row's body: the pages listed so far plus the ones just read, each once and in
 * reading order. It has no verbatim output, so the list names no raw control.
 */
export function readPagesDetail(
  current: StepDetail | undefined,
  pages: readonly ToolProgressPage[]
): StepDetail {
  const listed = current?.list?.records ?? [];
  const known = new Set(listed.map((record) => record.url));
  const added = firstPerUrl(pages)
    .filter((page) => !known.has(page.url))
    .map((page) => pageRecord({ url: page.url, title: text(page.title) }));
  const records = [...listed, ...added].slice(0, MAX_LIST_RECORDS);
  return { list: { records, rawLabel: "" } };
}
