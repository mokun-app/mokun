/**
 * Normalize tool-call arguments from heterogeneous model outputs.
 *
 * Remote/local models often emit XML parameters or JSON tool_calls where array/object
 * fields are stringified (e.g. paths: "[\"a.ts\",\"b.ts\"]"). Qwen-style XML and
 * OpenRouter free models are common sources — see Qwen function-calling docs and
 * vLLM Hermes/Qwen XML parsers, which still deliver arguments as JSON strings
 * that the application must parse and coerce before execution.
 */

import { parseJsonLenient, repairJsonLikeToolString } from "./json-repair.js";
import { strictJsonStructure, TEXT_MAP_KEYS, TEXT_SCALAR_KEYS } from "./tool-arg-text-keys.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

export { repairJsonLikeToolString } from "./json-repair.js";

/** Parse a JSON string; unwrap one level if the model double-encoded JSON. */
export function parseToolArgumentsJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const repaired = parseJsonLenient(trimmed, {
      extractFromProse: true,
      expectRoot: "object"
    });
    if (!repaired.ok) throw new Error(repaired.error);
    parsed = repaired.value;
  }
  if (typeof parsed === "string") {
    const inner = parsed.trim();
    if (
      (inner.startsWith("{") && inner.endsWith("}")) ||
      (inner.startsWith("[") && inner.endsWith("]"))
    ) {
      const innerParsed = parseJsonLenient(inner, { extractFromProse: false });
      if (innerParsed.ok) parsed = innerParsed.value;
    }
  }
  return parsed;
}

const SCALAR_NUMBER_TEXT = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * The number / boolean / null a scalar-looking text names, only when that
 * value prints back as the same text (`String(Number(s)) === s`); undefined
 * when converting would change what the text says.
 */
export function exactScalarFromText(text: string): number | boolean | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;
  if (!SCALAR_NUMBER_TEXT.test(trimmed)) return undefined;
  const number = Number(trimmed);
  return Number.isFinite(number) && String(number) === trimmed ? number : undefined;
}

/**
 * Broken JSON rather than prose: a double-quoted token, a single-quoted key,
 * or an object with an unquoted key (`{type: paragraph}`). Bracketed prose
 * carries none of these — "[Datum]", "[^45]", "[sic]", "[Ort, Datum]".
 */
export const JSON_SYNTAX_RE = /"|'[^'\n]*'\s*:|\{\s*[A-Za-z_$][\w$-]*\s*:/;

/** An array opens with a JSON value (`"`, `'`, `{`, `[`, a number or literal) or closes at once. */
const JSON_ARRAY_OPEN_RE = /^\[\s*(?:["'{[\]\d-]|true\b|false\b|null\b)/;

/**
 * Whether a bracketed/braced string that fails strict JSON is a JSON slip worth
 * repairing, not text that merely contains a quote: a CSS attribute selector
 * (`[data-ex="gripper"]`) has a quote and would repair to `["data-ex=","gripper"]`.
 * An array must open with a JSON value; an object needs JSON key syntax.
 */
export function isRepairableJsonText(text: string): boolean {
  const trimmed = text.trim();
  if (!JSON_SYNTAX_RE.test(trimmed)) return false;
  return trimmed.startsWith("[") ? JSON_ARRAY_OPEN_RE.test(trimmed) : true;
}

/**
 * Coerce stringified JSON scalars/arrays/objects into native JS values — one
 * reading rule for every string, at any depth, in every tool:
 *  - a scalar converts only when it prints back as the same text: "3" → 3,
 *    but "2.0", "1.70", "13.800", "007", "1e3", "12,5" stay text (a version
 *    "2.0" must not become the number 2);
 *  - a container string parses as JSON; lenient repair runs only when the
 *    string shows JSON syntax (`JSON_SYNTAX_RE`). Repair turns bracketed prose
 *    into lists: "[Datum]" would become ["Datum"] and a title-page paragraph
 *    would be dropped.
 * Free-text keys (`tool-arg-text-keys.ts`) keep even exact scalars as text.
 */
export function coerceLooseJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(coerceLooseJsonValue);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(record)) {
      const name = argumentKey(record, key);
      out[name] = coerceNamedValue(name, entry);
    }
    return out;
  }
  if (typeof value !== "string") return value;

  const trimmed = value.trim();
  if (!trimmed) return value;
  const looksContainer =
    (trimmed.startsWith("[") && trimmed.endsWith("]")) ||
    (trimmed.startsWith("{") && trimmed.endsWith("}"));
  if (!looksContainer) {
    const scalar = exactScalarFromText(trimmed);
    return scalar === undefined ? value : scalar;
  }
  try {
    return coerceLooseJsonValue(JSON.parse(trimmed) as unknown);
  } catch {
    if (!isRepairableJsonText(trimmed)) return value;
  }
  const parsed = parseJsonLenient(trimmed, { extractFromProse: true, expectRoot: "any" });
  if (parsed.ok) {
    // jsonrepair may quote an ambiguous scalar such as `01` and return the
    // exact same string. Re-entering the coercer would recurse forever.
    if (parsed.value === trimmed) return value;
    return coerceLooseJsonValue(parsed.value);
  }
  // Last chance: tool-arg preflight may leave a still-invalid string for
  // callers that only need a rewritten shape (presentation quirks).
  const rewritten = repairJsonLikeToolString(trimmed);
  if (rewritten !== trimmed) {
    const again = parseJsonLenient(rewritten, { extractFromProse: true, expectRoot: "any" });
    if (again.ok) {
      if (again.value === trimmed || again.value === rewritten) return value;
      return coerceLooseJsonValue(again.value);
    }
  }
  return value;
}

/**
 * A key with surrounding whitespace (`"id "`) or a trailing colon/quote
 * (`"meta:"`, `"width'"`) is a generation slip, never a name the model meant —
 * a local model sent `{"op":"move","id ":"el_1"}` four times and got "names no
 * element" four times. Trimmed; an exact key of the same name wins over its
 * padded twin.
 */
export function argumentKey(record: Record<string, unknown>, key: string): string {
  const trimmed = trimTrailing(key.trim().replace(/^["']+/, ""), ":\"'", true);
  return trimmed && trimmed !== key && !Object.prototype.hasOwnProperty.call(record, trimmed)
    ? trimmed
    : key;
}

/** A value under a free-text key (`tool-arg-text-keys.ts`): its string stays text unless it is strict JSON structure. */
function coerceTextKey(value: unknown): unknown {
  if (typeof value !== "string") return coerceLooseJsonValue(value);
  const structure = strictJsonStructure(value);
  return structure === undefined ? value : coerceLooseJsonValue(structure);
}

/** An object of free text by entry (`TEXT_MAP_KEYS`): a stringified object parses, its strings stay text. */
function coerceTextMap(value: unknown): unknown {
  const record = typeof value === "string" ? strictJsonStructure(value) : value;
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return coerceLooseJsonValue(value);
  }
  return Object.fromEntries(
    Object.entries(record).map(([slot, entry]) => [
      slot,
      typeof entry === "string" ? entry : coerceLooseJsonValue(entry)
    ])
  );
}

/** A value under its argument name: free text keeps its strings, everything else reads by the one loose rule. */
function coerceNamedValue(name: string, value: unknown): unknown {
  if (TEXT_SCALAR_KEYS.has(name)) return coerceTextKey(value);
  return TEXT_MAP_KEYS.has(name) ? coerceTextMap(value) : coerceLooseJsonValue(value);
}

/** Return normalized JSON string for a tool-call arguments payload, or null if invalid. */
export function normalizeToolArgumentsJson(raw: string): string | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = parseToolArgumentsJson(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return JSON.stringify(parsed);
  } catch {
    const repaired = parseJsonLenient(raw, { extractFromProse: true, expectRoot: "object" });
    if (!repaired.ok) return null;
    if (!repaired.value || typeof repaired.value !== "object" || Array.isArray(repaired.value)) {
      return null;
    }
    return JSON.stringify(repaired.value);
  }
}

/**
 * Arguments bytes for history / provider re-send after a tool-call generate turn.
 *
 * When the streamed fragment already parses as a JSON object, keep those exact
 * bytes. Re-`JSON.stringify` after coerce (key order, whitespace, escapes) makes
 * the next request diverge from what llama.cpp just decoded — LCP then drops
 * the whole generation span (`f_keep` ≈ pre-gen / total) and re-prefills tens
 * of thousands of tokens. Execution still runs `parseNormalizedToolArguments`
 * / the airlock independently.
 *
 * Only fall through to {@link normalizeToolArgumentsJson} when the stream was
 * not valid JSON and must be repaired to stay executable.
 */
export function preferStreamedToolArgumentsJson(raw: string): string | null {
  if (!raw) return null;
  for (const candidate of [raw, raw.trim()]) {
    if (!candidate) continue;
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return candidate;
      }
    } catch (error) {
      // try trim / fall through to repair
      noteSuppressedError("tool-arg-json.preferStreamedToolArgumentsJson", error, "probe");
    }
  }
  return normalizeToolArgumentsJson(raw);
}

/** Accept arrays or JSON/stringified JSON arrays of strings. */
export function coerceStringArray(value: unknown, max = Number.POSITIVE_INFINITY): string[] {
  const coerced = coerceLooseJsonValue(value);
  if (Array.isArray(coerced)) {
    return coerced
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim())
      .slice(0, max);
  }
  if (typeof coerced === "string" && coerced.trim()) {
    return [coerced.trim()].slice(0, max);
  }
  return [];
}

/**
 * The scalar a model wrapped where plain text was meant — `{text: "Ziele"}`,
 * `{value: 3}`, `{content: "..."}`, an XML-to-JSON text node (`{"$t": "x"}`,
 * `#text`, `_text`, `@value`), optionally tagged `{type: "text", text: "x"}`.
 * Undefined for anything else: an object with further fields means more than
 * text and must be refused by the caller, never flattened to "" (a
 * `heading: {text: "Nächste Schritte"}` would vanish from a Word section that
 * is reported as appended).
 */
export function unwrapTextWrapper(value: unknown): string | number | boolean | undefined {
  let current = value;
  for (let depth = 0; depth < 4; depth += 1) {
    if (
      typeof current === "string" ||
      typeof current === "number" ||
      typeof current === "boolean"
    ) {
      return current;
    }
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    const entries = Object.entries(current as Record<string, unknown>).filter(
      ([key]) => key !== "type"
    );
    if (entries.length !== 1) return undefined;
    const [key, inner] = entries[0]!;
    if (!TEXT_WRAPPER_KEYS.has(key) && !/^[$#_@]/.test(key)) return undefined;
    current = inner;
  }
  return undefined;
}

const TEXT_WRAPPER_KEYS: ReadonlySet<string> = new Set(["text", "value", "content"]);

/**
 * XML <parameter> values (string | repeated string) as a tool-arg record. The
 * wire writes every value as text, so this is the dialect's own syntax decode
 * (exact scalars, JSON containers; free-text keys stay text); declared string
 * slots never reach it (`xml.ts` keeps them verbatim). Slot typing proper is
 * the airlock's.
 */
export function normalizeXmlParameterRecord(
  raw: Record<string, string | string[]>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      const merged: unknown[] = [];
      for (const entry of value) {
        const coerced = coerceLooseJsonValue(entry);
        if (Array.isArray(coerced)) merged.push(...(coerced as unknown[]));
        else merged.push(coerced);
      }
      out[key] = merged.length === 1 ? merged[0] : merged;
      continue;
    }
    out[key] = TEXT_SCALAR_KEYS.has(key) ? coerceTextKey(value) : coerceLooseJsonValue(value);
  }
  return out;
}

function uniqueEditPath(edits: unknown): string | undefined {
  if (!Array.isArray(edits)) return undefined;
  const paths = new Set<string>();
  for (const item of edits) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const path = (item as { path?: unknown }).path;
    if (typeof path === "string" && path.trim()) paths.add(path.trim());
  }
  return paths.size === 1 ? [...paths][0] : undefined;
}

/** Only a path the call itself names (one `edits[].path`) is inferred; never ambient state. */
export function inferMissingReplacePath(args: Record<string, unknown>): void {
  if (typeof args.path === "string" && args.path.trim()) return;
  const hasReplace = typeof args.old_string === "string" || typeof args.new_string === "string";
  if (!hasReplace) return;
  const inferred = uniqueEditPath(args.edits) || "";
  if (!inferred) return;
  args.path = inferred;
  args.path_inferred = inferred;
}

/**
 * A stringified arguments object read without knowing its tool: invalid text
 * and anything that is not an object read as `{}`.
 */
export function parseArgumentObject(raw: string): Record<string, unknown> {
  if (!raw?.trim()) return {};
  let parsed: unknown;
  try {
    parsed = parseToolArgumentsJson(raw);
  } catch (error) {
    noteSuppressedError("tool-arg-json.parseArgumentObject", error, "probe");
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const args = parsed as Record<string, unknown>;
  inferMissingReplacePath(args);
  return args;
}
