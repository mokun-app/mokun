/**
 * A JSON MCP result as a person reads it (`StepDetail.list`): the records it
 * lists, each with a name and a few readable values. Opaque ids and tokens,
 * nested data and flags stay out; the verbatim output remains the step's
 * `output`, which clients keep behind a "show raw" control.
 */

import { truncate } from "../../utils/text-utils.js";
import { splitSentences } from "../../utils/text-segmentation.js";
import { phrase, renderBasePhrase } from "../presentation/display-catalog/render-phrase.js";
import {
  humanizeIdentifier,
  isActionDescriptor,
  isIdentifierKey,
  isOpaqueToken,
  parseMcpJson,
  resultRows
} from "../presentation/mcp-result-records.js";
import type { StepDetailList, StepDetailRecord } from "../../contracts/presentation-types.js";

/** Records shown before "N more". @provenance cap */
export const MAX_LIST_RECORDS = 12;
/** Values shown beside a record's name. @provenance cap */
export const MAX_RECORD_FIELDS = 4;
/** One shown value. @provenance cap */
const MAX_VALUE_CHARS = 80;
/** Entries of a list-valued field. @provenance cap */
const MAX_VALUE_ENTRIES = 3;

const TITLE_KEYS = [
  "displayName",
  "display_name",
  "name",
  "title",
  "subject",
  "label",
  "summary",
  "fullName",
  "full_name"
];

const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})[^]*)?$/;

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** An ISO date or date-time as `YYYY-MM-DD` / `YYYY-MM-DD hh:mm` (local time); other text unchanged. */
function formatDate(text: string): string {
  const match = ISO_DATE_RE.exec(text);
  if (!match) return text;
  if (match[2] === undefined) return match[1]!;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return match[1]!;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function scalarText(value: unknown, key: string): string | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : undefined;
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text || isOpaqueToken(text)) return undefined;
  if (key === "description") return truncate(splitSentences(text)[0] ?? text, MAX_VALUE_CHARS, "…");
  return truncate(formatDate(text), MAX_VALUE_CHARS, "…");
}

export function fieldText(value: unknown, key: string): string | undefined {
  if (!Array.isArray(value)) return scalarText(value, key);
  const parts = value
    .map((entry) => scalarText(entry, key))
    .filter((entry): entry is string => entry !== undefined);
  if (parts.length === 0 || parts.length !== value.length) return undefined;
  const shown = parts.slice(0, MAX_VALUE_ENTRIES).join(", ");
  return parts.length > MAX_VALUE_ENTRIES ? `${shown}, …` : shown;
}

function recordOf(row: Record<string, unknown>): StepDetailRecord | undefined {
  const descriptor = isActionDescriptor(row);
  let titleKey = TITLE_KEYS.find((key) => scalarText(row[key], key) !== undefined);
  let title = descriptor && typeof row.name === "string" ? humanizeIdentifier(row.name) : undefined;
  if (title !== undefined) titleKey = "name";
  title ??= titleKey ? scalarText(row[titleKey], titleKey) : undefined;
  const fields: { label: string; value: string }[] = [];
  for (const [key, raw] of Object.entries(row)) {
    if (key === titleKey || isIdentifierKey(key)) continue;
    const value = fieldText(raw, key);
    if (value === undefined) continue;
    if (title === undefined && typeof raw === "string") {
      title = value;
      continue;
    }
    if (fields.length < MAX_RECORD_FIELDS) fields.push({ label: humanizeIdentifier(key), value });
  }
  if (title === undefined) return undefined;
  return { title, ...(fields.length > 0 ? { fields } : {}) };
}

/** `records` as the step's list; `total` is how many the result lists, for the "+N more" label. */
export function detailList(records: StepDetailRecord[], total: number): StepDetailList {
  const hidden = total - records.length;
  const rawLabelPhrase = phrase("detail.show_raw");
  const moreLabelPhrase = hidden > 0 ? phrase("collapse.more", { count: hidden }) : undefined;
  return {
    records,
    rawLabel: renderBasePhrase(rawLabelPhrase),
    rawLabelPhrase,
    ...(moreLabelPhrase ? { moreLabel: renderBasePhrase(moreLabelPhrase), moreLabelPhrase } : {})
  };
}

/** The list view of a JSON result body; undefined when it has no readable records. */
export function mcpDetailList(body: string): StepDetailList | undefined {
  const value = parseMcpJson(body);
  const found = value === undefined ? undefined : resultRows(value);
  if (!found) return undefined;
  const records = found.rows
    .slice(0, MAX_LIST_RECORDS)
    .map(recordOf)
    .filter((record): record is StepDetailRecord => record !== undefined);
  return records.length > 0 ? detailList(records, found.total) : undefined;
}

/** `Label: value` pairs of a record's readable scalars: no ids, opaque tokens, flags or nested data. */
export function readableFields(
  record: Record<string, unknown>,
  max: number
): { label: string; value: string }[] {
  const fields: { label: string; value: string }[] = [];
  for (const [key, raw] of Object.entries(record)) {
    if (fields.length >= max) break;
    if (isIdentifierKey(key)) continue;
    const value = scalarText(raw, key);
    if (value !== undefined) fields.push({ label: humanizeIdentifier(key), value });
  }
  return fields;
}
