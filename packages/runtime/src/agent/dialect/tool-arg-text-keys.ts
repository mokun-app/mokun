/**
 * Free-text argument keys — a string there is text by contract, at any depth
 * of the arguments (a block's `text`, a run's `text`, an edit op's `find`).
 *
 * Slot-typed readers of a value (`coerceLooseJsonValue`, `normalizeXmlParameterRecord`)
 * share one reading rule; the executor does not read values at all, the airlock
 * types them by slot. Under that rule a
 * number converts only when it prints back the same, bracketed prose is never
 * "repaired" into a list. These keys go one step further: even an exact
 * number stays text — a title "2024", a path "1", a footnote "12" (airlock
 * fidelity: no silent narrowing) — and a container parses only as strict JSON
 * structure (a stringified object, or a list of strings/objects; "[1]" and
 * "[2024]" are markers and years, not lists).
 *
 * The list is checked against every builtin schema
 * (`tool-arg-text-keys.inventory.test.ts`): a key declared with a non-string
 * type anywhere may not join it.
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";

export const TEXT_SCALAR_KEYS: ReadonlySet<string> = new Set([
  "query",
  "pattern",
  "ref",
  "path",
  "text",
  "title",
  "name",
  "needle",
  "paragraph",
  "caption",
  "comment",
  "footnote",
  "find",
  "replace",
  "replacement",
  "old_string",
  "new_string",
  "description"
]);

/**
 * Keys whose value is an object of free text by entry: every string under it
 * stays text, whatever it looks like (`workspace_append` `slots`: a slide
 * number "6" is the slide's text, not the number 6).
 */
export const TEXT_MAP_KEYS: ReadonlySet<string> = new Set(["slots"]);

/** The structure a text-key string encodes as strict JSON; undefined keeps the string. */
export function strictJsonStructure(value: string): unknown {
  const trimmed = value.trim();
  const container =
    (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
    (trimmed.startsWith("{") && trimmed.endsWith("}"));
  if (!container) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    noteSuppressedError("tool-arg-text-keys.strictJsonStructure", error, "probe");
    return undefined;
  }
  if (!parsed || typeof parsed !== "object") return undefined;
  // "[1]", "[2024]": bracketed numbers in prose are markers or years, not a list.
  if (
    Array.isArray(parsed) &&
    !parsed.every(
      (entry) => typeof entry === "string" || (entry !== null && typeof entry === "object")
    )
  ) {
    return undefined;
  }
  return parsed;
}
