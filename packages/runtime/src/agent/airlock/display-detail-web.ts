/**
 * The expanded body of a `web_search` result: one list record per hit, read by
 * structure only — a JSON array of rows (or `{ results }`), a TOON table, or
 * the sections of a fan-out (`=== Results for query N: "…" ===`), each of which
 * is one of those. A shape that is none of them yields no body.
 */

import { parseJsonLenient } from "../dialect/json-repair.js";
import { progressHostLabel } from "../../display-catalog/tool-progress.js";
import { truncate } from "../../utils/text-utils.js";
import { asRecord } from "../../utils/unknown-record.js";
import { parseToonTables } from "../presentation/formatters/toon-formatters.js";
import type { StepDetail, StepDetailRecord } from "../../contracts/presentation-types.js";
import { detailList, MAX_LIST_RECORDS } from "./display-detail-list.js";

/** One hit's title or URL in the row. @provenance cap */
const MAX_HIT_CHARS = 160;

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
