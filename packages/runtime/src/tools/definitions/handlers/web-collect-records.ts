import path from "node:path";
import { normalizeRelPath } from "../../../workspace/workspace-scan-utils.js";
import { latinEquivalentLength } from "../../../utils/text-segmentation.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import {
  resolveValidatedWriteTarget,
  type WriteTargetContext
} from "../../artifact/write-target.js";
import { displayGrantedPath } from "../../sandbox-roots.js";

import { truncate } from "../../../utils/text-utils.js";
import { trimEnds, trimTrailing } from "../../../utils/char-trim.js";
export interface WebCollectPage {
  url: string;
  engine: "crawl4ai" | "web_fetch";
  markdown: string;
  title?: string;
  crawlError?: string;
  /** Why the page could not be fetched at all — distinct from a page that fetched empty. */
  fetchError?: string;
}

export interface WebCollectRecord {
  id: string;
  source_url: string;
  /** Static extraction writes `heading` .. `post`; a dynamic page reports its own kind (default `dom_item`). */
  kind: string;
  title?: string;
  text: string;
  url?: string;
  image_url?: string;
  /** Structured numeric fields a collection carried, keyed by metric name. */
  metrics?: Record<string, number>;
}

// Site chrome that static scrapers capture when a page renders its real
// content client-side (SPA / infinite scroll) is short: navigation links and
// boilerplate fragments. Measured in Latin equivalents, so a Japanese menu
// item weighs like an English one — no word list of any language.
export function recordIsLowSignal(record: WebCollectRecord): boolean {
  // Structured records (a real post with metrics/image/url) are always signal,
  // even when their caption text is short or empty.
  if (record.kind === "post") return false;
  if (record.metrics && Object.keys(record.metrics).length > 0) return false;
  const text = (record.text || "").trim();
  if (!text) return true;
  const weight = latinEquivalentLength(text);
  if (record.kind === "link" && weight <= 24) return true;
  return weight <= 16;
}

// Returns the share (0..1) of collected records that look like site chrome /
// boilerplate rather than the target dataset.
export function lowSignalShare(records: WebCollectRecord[]): number {
  if (records.length === 0) return 1;
  const low = records.filter(recordIsLowSignal).length;
  return low / records.length;
}

export function slugFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const raw = trimTrailing(`${parsed.hostname}${parsed.pathname}`, "/") || parsed.hostname;
    return trimEnds(raw.toLowerCase().replace(/[^a-z0-9]+/g, "-"), "-").slice(0, 80);
  } catch {
    return `collection-${Date.now()}`;
  }
}

/**
 * With `target` the path is a model-chosen write and goes through the shared
 * write-target resolver (chat `artifacts/` redirect, write grants); without it the
 * path is one a handler already resolved and is only re-validated.
 */
export function resolveWorkspaceOutputPath(
  workspaceRoot: string,
  requestedPath: unknown,
  defaultRel: string,
  target?: OutputTargetContext
): { abs: string; rel: string } {
  const raw =
    typeof requestedPath === "string" && requestedPath.trim() ? requestedPath.trim() : defaultRel;
  const ctx: WriteTargetContext = { workspaceRoot, ...target };
  try {
    const resolved = resolveValidatedWriteTarget(raw, ctx, target ? "author" : "entry");
    return { abs: resolved.absPath, rel: displayGrantedPath(resolved.absPath, ctx) };
  } catch (error) {
    throw new Error(
      `web_collect: output path escapes workspace root (${unknownErrorMessage(error)})`
    );
  }
}

export type OutputTargetContext = Pick<WriteTargetContext, "grants" | "deliverableScope">;

/** The JSONL ledger and its summary / raw-markdown siblings, each validated as a write target. */
export function resolveCollectOutputs(
  workspaceRoot: string,
  requestedPath: unknown,
  defaultRel: string,
  target: OutputTargetContext = {}
): { output: Resolved; summary: Resolved; raw: Resolved; dynamicRaw: Resolved } {
  const ctx: WriteTargetContext = { workspaceRoot, ...target };
  const output = resolveWorkspaceOutputPath(workspaceRoot, requestedPath, defaultRel, target);
  const sibling = (suffix: string): Resolved => {
    const abs = path.join(
      path.dirname(output.abs),
      path.posix.basename(deriveSiblingPath(output.rel, suffix))
    );
    const resolved = resolveValidatedWriteTarget(abs, ctx, "entry").absPath;
    return { abs: resolved, rel: displayGrantedPath(resolved, ctx) };
  };
  return {
    output,
    summary: sibling(".summary.json"),
    raw: sibling(".raw.md"),
    // Written later by the browser-rendered follow-up, which checkpoints nothing itself.
    dynamicRaw: sibling(".dynamic.raw.json")
  };
}

type Resolved = { abs: string; rel: string };

export function deriveSiblingPath(relPath: string, suffix: string): string {
  const parsed = path.posix.parse(normalizeRelPath(relPath));
  const base = parsed.ext ? parsed.name : parsed.base;
  return path.posix.join(parsed.dir, `${base}${suffix}`);
}

function trimRecordText(text: string): string {
  return truncate(text.replace(/\s+/g, " ").trim(), 2_000, "");
}

export function extractMarkdownTitle(markdown: string): string | undefined {
  const heading = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim();
  if (heading) return truncate(heading, 200, "");
  const title = markdown.match(/^title:\s*(.+)$/im)?.[1]?.trim();
  return title ? truncate(title, 200, "") : undefined;
}

/** Default metric names for the ordered counts the browser-DOM collection script reads off a card (`dynamic-browser-collection.ts`). */
export const ENGAGEMENT_METRIC_ORDER = ["likes", "comments", "shares"] as const;

/** Record properties (besides `metrics.*`) a declared collect field can name. */
const RECORD_FIELD_KEYS = ["title", "text", "url", "image_url"] as const;

function isRecordFieldKey(field: string): field is (typeof RECORD_FIELD_KEYS)[number] {
  return (RECORD_FIELD_KEYS as readonly string[]).includes(field);
}

/**
 * The fields the model declared the records must carry: its `fields` list plus
 * the metric names of `schema.metric_order`. Record properties (url, image_url…)
 * are content fields; every other name is a metric the page has to render.
 */
export function declaredCollectFields(
  fields: readonly string[],
  schema: unknown
): { fields: string[]; metricFields: string[] } {
  const declared = [...new Set([...fields, ...(resolveSchemaMetricOrder(schema) ?? [])])];
  return { fields: declared, metricFields: declared.filter((field) => !isRecordFieldKey(field)) };
}

/** Which declared fields at least one collected record carries. */
export function capturedCollectFields(
  requestedFields: string[],
  records: WebCollectRecord[]
): string[] {
  return requestedFields.filter((field) =>
    records.some((record) =>
      isRecordFieldKey(field) ? Boolean(record[field]) : record.metrics?.[field] != null
    )
  );
}

/** Stable key for deduping collected records (permalink/image first, else text). */
function recordDedupeKey(record: WebCollectRecord): string {
  const identity = record.url || record.image_url;
  if (identity) return identity.trim().toLowerCase();
  return `${record.kind}::${(record.text || "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 200)}`;
}

/**
 * Dedupe across the full merged record set. `extractStructuredRecordsFromMarkdown`
 * only dedupes within a single page, so overlapping items across paginated URLs
 * would otherwise double-count once the per-page records are concatenated.
 */
export function dedupeWebCollectRecords(records: WebCollectRecord[]): WebCollectRecord[] {
  const seen = new Set<string>();
  const out: WebCollectRecord[] = [];
  for (const record of records) {
    const key = recordDedupeKey(record);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(record);
  }
  return out;
}

function resolveSchemaMetricOrder(schema: unknown): string[] | null {
  if (!schema || typeof schema !== "object") return null;
  const obj = schema as Record<string, unknown>;
  const raw = obj.metric_order ?? obj.metrics;
  if (!Array.isArray(raw)) return null;
  const order = raw
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .map((value) => value.trim());
  return order.length > 0 ? order : null;
}

/**
 * Optional schema-driven renaming of the positional engagement metric keys. A
 * caller schema like `{ metric_order: ["likes","comments","reposts"] }` maps the
 * canonical likes/comments/shares onto site-specific names so the persisted
 * records match what was requested.
 */
export function applySchemaMetricAliases(
  records: WebCollectRecord[],
  schema: unknown
): WebCollectRecord[] {
  const customOrder = resolveSchemaMetricOrder(schema);
  if (!customOrder) return records;
  const rename = new Map<string, string>();
  ENGAGEMENT_METRIC_ORDER.forEach((canonical, index) => {
    const custom = customOrder[index];
    if (custom && custom !== canonical) rename.set(canonical, custom);
  });
  if (rename.size === 0) return records;
  return records.map((record) => {
    if (!record.metrics) return record;
    const metrics: Record<string, number> = {};
    for (const [key, value] of Object.entries(record.metrics)) {
      metrics[rename.get(key) ?? key] = value;
    }
    return { ...record, metrics };
  });
}

function extractLinks(text: string): Array<{ label: string; url: string; image?: boolean }> {
  const links: Array<{ label: string; url: string; image?: boolean }> = [];
  for (const match of text.matchAll(/(!?)\[([^\]]{1,240})\]\((https?:\/\/[^)\s]+)\)/g)) {
    links.push({
      label: trimRecordText(match[2] ?? ""),
      url: (match[3] ?? "").trim(),
      ...(match[1] === "!" ? { image: true } : {})
    });
  }
  for (const match of text.matchAll(/(?<!\()https?:\/\/[^\s<>)"']+/g)) {
    const url = trimTrailing(match[0], "),.;");
    if (!links.some((link) => link.url === url)) {
      links.push({ label: url, url });
    }
  }
  return links.slice(0, 200);
}

export function extractRecordsFromMarkdown(
  markdown: string,
  sourceUrl: string,
  maxItems: number
): WebCollectRecord[] {
  const records: WebCollectRecord[] = [];
  const title = extractMarkdownTitle(markdown);

  const addRecord = (record: Omit<WebCollectRecord, "id" | "source_url">) => {
    if (records.length >= maxItems) return;
    const text = trimRecordText(record.text);
    if (!text) return;
    records.push({
      id: `${records.length + 1}`,
      source_url: sourceUrl,
      ...record,
      text
    });
  };

  const lines = markdown
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (const line of lines) {
    if (records.length >= maxItems) break;
    const heading = line.match(/^#{1,4}\s+(.+)/)?.[1];
    if (heading) {
      addRecord({ kind: "heading", title: truncate(heading, 200, ""), text: heading });
      continue;
    }
    const listItem = line.match(/^(?:[-*+]|\d+[.)])\s+(.+)/)?.[1];
    if (listItem && listItem.length > 20) {
      addRecord({ kind: "list_item", ...(title ? { title } : {}), text: listItem });
    }
  }

  if (records.length < maxItems) {
    const paragraphs = markdown
      .split(/\n{2,}/)
      .map((part) => part.replace(/^#{1,6}\s+/gm, "").trim())
      .filter((part) => part.length >= 80 && !/^[-*+]\s/m.test(part))
      .slice(0, maxItems - records.length);
    for (const paragraph of paragraphs) {
      addRecord({ kind: "paragraph", ...(title ? { title } : {}), text: paragraph });
    }
  }

  if (records.length < maxItems) {
    for (const link of extractLinks(markdown)) {
      addRecord({
        kind: "link",
        title: link.label,
        text: link.label || link.url,
        url: link.url,
        ...(link.image ? { image_url: link.url } : {})
      });
    }
  }

  if (records.length === 0 && markdown.trim()) {
    addRecord({ kind: "page", ...(title ? { title } : {}), text: truncate(markdown, 6_000, "") });
  }

  return records;
}
