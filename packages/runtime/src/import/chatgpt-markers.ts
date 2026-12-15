/**
 * ChatGPT writes citations, entity names, maps and image groups into an answer
 * as private-use markers (`U+E200 kind U+E202 payload U+E201`) and stores what
 * the reader saw beside the message, in `metadata.content_references`. This
 * turns the markers back into that visible text. Only ChatGPT's own code
 * points are touched: other private-use characters (terminal prompt glyphs)
 * belong to the text.
 */
import { asRecord } from "../utils/unknown-record.js";
import { nonEmptyString } from "./import-text.js";

const MARKER_RE = /( ?)(([^]*)|【\d+(?::\d+)?†[^】]*】)/gu;
const FIELD_SEPARATOR = "";
/** Highlight brackets and separators that stand outside a marker and show nothing. */
const STRAY_RE = /[-]/gu;
/** A link whose target the export left empty, as product names have. */
const EMPTY_LINK_RE = /\[([^\]\n]*)\]\(\)/gu;

const NAMED_IN_JSON = new Set(["entity", "product_entity"]);
const NAMED_IN_FIELD = new Set(["url", "link_title", "video"]);

function linkOf(value: unknown): string | undefined {
  const record = asRecord(value);
  const url = nonEmptyString(record?.url);
  if (!url) return undefined;
  const title = (nonEmptyString(record?.title) ?? url).replace(/[[\]\s]+/gu, " ").trim();
  return `[${title}](${url})`;
}

/** What the reader saw for one reference; "" for one the app kept hidden. */
function visibleText(reference: Record<string, unknown>): string {
  const alt = nonEmptyString(reference.alt);
  if (alt) return alt.replace(EMPTY_LINK_RE, "$1");
  const items: unknown[] = Array.isArray(reference.items) ? reference.items : [];
  const links = items.map(linkOf).filter((link) => link !== undefined);
  if (links.length > 0) return `(${links.join(", ")})`;
  const file = reference.type === "file" ? nonEmptyString(reference.name) : undefined;
  return file ? `(${file})` : "";
}

/** The name a marker without a stored reference carries itself, so its sentence keeps the word. */
function ownName(payload: string): string {
  const [kind = "", ...fields] = payload.split(FIELD_SEPARATOR);
  if (NAMED_IN_FIELD.has(kind)) return fields[0] ?? "";
  if (!NAMED_IN_JSON.has(kind)) return "";
  // `["type","Name",…]`: read by pattern, a cut-off payload is not valid JSON.
  return /^\["[^"]*",\s*"([^"]*)"/u.exec(fields[0] ?? "")?.[1] ?? "";
}

/** `text` as the reader saw it, from the message's own `metadata`. */
export function resolveChatgptMarkers(text: string, metadata: unknown): string {
  const stored = asRecord(metadata)?.content_references;
  const visible = new Map<string, string>();
  for (const item of Array.isArray(stored) ? (stored as unknown[]) : []) {
    const reference = asRecord(item);
    const marker = reference?.matched_text;
    if (!reference || typeof marker !== "string" || visible.has(marker)) continue;
    visible.set(marker, visibleText(reference));
  }
  return text
    .replace(MARKER_RE, (_match, space: string, marker: string, payload?: string) => {
      const shown = visible.get(marker) ?? ownName(payload ?? "");
      return shown ? `${space}${shown}` : "";
    })
    .replace(STRAY_RE, "");
}
