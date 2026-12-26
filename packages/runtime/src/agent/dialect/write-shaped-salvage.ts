/**
 * Schema-guided salvage of write-shaped tool arguments that structural JSON
 * repair cannot parse: the file body is taken as raw bytes.
 */

import type { JsonRepairResult } from "./json-repair.js";

/** Free-form file-body fields on write tools — unescaped quotes live here. */
const WRITE_SHAPED_STRING_FIELDS = ["content", "html", "body", "new_string"] as const;

/**
 * Last-resort salvage when jsonrepair cannot parse write-tool arguments.
 * Treats the primary string field as raw file bytes instead of JSON, so a
 * oneshot CSS/HTML dump with interior `"` still lands.
 */
export function salvageWriteShapedJson(raw: string): JsonRepairResult {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{")) {
    return { ok: false, error: "not an object" };
  }
  const present = WRITE_SHAPED_STRING_FIELDS.filter(
    (key) => openingQuoteAfterKey(trimmed, key) >= 0
  );
  if (present.length === 0) {
    return { ok: false, error: "not write-shaped" };
  }
  const field = present.includes("content")
    ? "content"
    : present.includes("html")
      ? "html"
      : present.includes("body")
        ? "body"
        : present[0]!;
  const text = extractGreedyStringField(trimmed, field);
  if (text === undefined) {
    return { ok: false, error: "write string field missing" };
  }
  const value: Record<string, unknown> = { [field]: text };
  const path = extractSimpleJsonStringField(trimmed, "path");
  if (path !== undefined) value.path = path;
  if (field === "new_string") {
    const old = extractSimpleJsonStringField(trimmed, "old_string");
    if (old !== undefined) value.old_string = old;
  }
  return {
    ok: true,
    value,
    text: JSON.stringify(value),
    repaired: true,
    notes: ["write_shaped_salvage"]
  };
}

function openingQuoteAfterKey(raw: string, key: string): number {
  const match = new RegExp(`"${key}"\\s*:\\s*"`).exec(raw);
  if (!match) return -1;
  return match.index + match[0].length;
}

function extractSimpleJsonStringField(raw: string, key: string): string | undefined {
  const match = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`).exec(raw);
  if (!match?.[1]) return undefined;
  try {
    return JSON.parse(`"${match[1]}"`) as string;
  } catch {
    return match[1];
  }
}

function extractGreedyStringField(raw: string, key: string): string | undefined {
  const start = openingQuoteAfterKey(raw, key);
  if (start < 0) return undefined;
  let end = raw.length;
  const after = raw.slice(start);
  const peeled = /"\s*\}\s*$/.exec(after);
  if (peeled) end = start + peeled.index;
  return unescapeJsonStringish(raw.slice(start, end));
}

function unescapeJsonStringish(value: string): string {
  return value
    .replace(/\\u([0-9a-fA-F]{4})/g, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replace(/\\(["\\/bfnrt])/g, (_match, ch: string) => {
      switch (ch) {
        case "b":
          return "\b";
        case "f":
          return "\f";
        case "n":
          return "\n";
        case "r":
          return "\r";
        case "t":
          return "\t";
        default:
          return ch;
      }
    });
}
