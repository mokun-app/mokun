/**
 * Labelled facts of a tool result for the expanded row (`StepDetail.facts`):
 * one key table turns known scalar keys of a result record into catalog-labelled
 * facts; every other key is plumbing and stays out.
 */

import { parseJsonLenient } from "../dialect/json-repair.js";
import { formatBytes, truncate } from "../../utils/text-utils.js";
import { isRecord } from "../../utils/unknown-record.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { StepDetailFact } from "../../contracts/step-detail-types.js";
import type {
  DisplayFactFormat,
  DisplayFactSpec,
  DisplayLabelKey
} from "../../tools/definitions/tool-display-card.js";

type FactLabel = DisplayLabelKey;
type FactFormat = DisplayFactFormat;
type FactSpec = DisplayFactSpec & { format: FactFormat };

/** One fact value in the row; a longer one is data the row cannot show whole. @provenance cap */
const MAX_FACT_VALUE_CHARS = 400;
/** Entries of a list-valued fact (deleted paths). @provenance cap */
const MAX_LIST_ENTRIES = 20;

/** The one key table: result key → catalog label and value format. */
const FACT_TABLE: readonly FactSpec[] = [
  {
    keys: ["url", "final_url", "verified_url", "sourceUrl", "href"],
    label: "detail.url",
    format: "text"
  },
  { keys: ["title", "page_title"], label: "detail.title", format: "text" },
  {
    keys: ["path", "outputPath", "output_path", "relativePath", "artifactPath", "file"],
    label: "detail.path",
    format: "text"
  },
  { keys: ["size", "size_bytes", "sizeBytes"], label: "detail.size", format: "bytes" },
  {
    keys: ["status_code", "httpStatus", "http_status", "status"],
    label: "detail.http_status",
    format: "http"
  },
  { keys: ["count", "total"], label: "detail.count", format: "count" },
  { keys: ["deleted", "deletedPaths", "deleted_paths"], label: "detail.deleted", format: "list" }
];

/** A fact whose label is Mokun's own word. */
export function labelledFact(
  label: FactLabel,
  value: string,
  valuePhrase?: DisplayPhrase
): StepDetailFact {
  const labelPhrase = phrase(label);
  return {
    label: renderBasePhrase(labelPhrase),
    labelPhrase,
    value: valuePhrase ? renderBasePhrase(valuePhrase) : value,
    ...(valuePhrase ? { valuePhrase } : {})
  };
}

/** A duration in milliseconds as `640 ms` / `2.4 s`. */
function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** One result value in a fact's format; undefined when it is not of that kind. */
export function formatValue(value: unknown, format: FactFormat): string | undefined {
  if (format === "duration_ms") {
    return typeof value === "number" && Number.isFinite(value) && value >= 0
      ? formatDuration(value)
      : undefined;
  }
  if (format === "list") {
    if (!Array.isArray(value))
      return typeof value === "string" ? formatValue(value, "text") : undefined;
    const rows = value
      .filter((row): row is string => typeof row === "string" && row.trim().length > 0)
      .slice(0, MAX_LIST_ENTRIES);
    return rows.length > 0 ? rows.join(", ") : undefined;
  }
  if (format === "length") return Array.isArray(value) ? String(value.length) : undefined;
  if (format === "bytes") {
    return typeof value === "number" && Number.isFinite(value) && value >= 0
      ? formatBytes(value)
      : undefined;
  }
  if (format === "http") {
    return typeof value === "number" && value >= 100 && value <= 599 ? String(value) : undefined;
  }
  if (format === "count") {
    return typeof value === "number" && Number.isFinite(value) && value >= 0
      ? String(value)
      : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value.trim()
    ? truncate(value.trim(), MAX_FACT_VALUE_CHARS, "…")
    : undefined;
}

/** Facts for the known keys of a result record, in table order. */
export function factsOfRecord(record: Record<string, unknown>): StepDetailFact[] {
  const facts: StepDetailFact[] = [];
  for (const spec of FACT_TABLE) {
    for (const key of spec.keys) {
      const value = formatValue(record[key], spec.format);
      if (value === undefined) continue;
      facts.push(labelledFact(spec.label, value));
      break;
    }
  }
  const { width, height } = record;
  if (typeof width === "number" && typeof height === "number" && width > 0 && height > 0) {
    facts.push(labelledFact("detail.dimensions", `${width}×${height}`));
  }
  return facts;
}

/** Flat `key: value` lines (a stored GUI summary of an older session) as a record. */
function parseFlatLines(body: string): Record<string, unknown> | null {
  const lines = body.split("\n").filter((line) => line.trim());
  if (lines.length < 2) return null;
  const record: Record<string, unknown> = {};
  for (const line of lines) {
    const match = /^([A-Za-z_][\w-]*): (.*)$/.exec(line.trim());
    if (!match?.[1]) return null;
    const raw = (match[2] ?? "").trim();
    record[match[1]] = /^-?\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : raw;
  }
  return record;
}

/** The result as a record: its JSON object (a trailing note allowed), else flat `key: value` lines. */
export function readResultRecord(body: string): Record<string, unknown> | null {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) {
    const parsed = parseJsonLenient(trimmed, { extractFromProse: true, expectRoot: "object" });
    return parsed.ok && isRecord(parsed.value) ? parsed.value : null;
  }
  return parseFlatLines(trimmed);
}
