/**
 * Lenient JSON repair plane for LLM output.
 *
 * One mechanism for the whole class — trailing commas, comments, unquoted keys,
 * truncation, Python-style escapes, and Mokun-specific tool-arg near-JSON —
 * instead of parallel regex stacks in StreamAccumulator / tool-arg-normalize /
 * airlock. Structural repair uses `jsonrepair` (JS counterpart to
 * mangiucugna/json_repair). Write-shaped tool args (`path` + a free-form
 * `content`/`html`/`body`/`new_string` field) get a schema-guided salvage pass
 * when jsonrepair throws — same class as json_repair `--schema-repair-mode
 * salvage`, kept here rather than a second library. Mokun-only preflight stays
 * thin and shared.
 */

import { jsonrepair } from "jsonrepair";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";

export type JsonRepairSuccess = {
  ok: true;
  value: unknown;
  text: string;
  repaired: boolean;
  notes: string[];
};

export type JsonRepairFailure = {
  ok: false;
  error: string;
};

export type JsonRepairResult = JsonRepairSuccess | JsonRepairFailure;

export interface ParseJsonLenientOptions {
  /**
   * When true (default), strip leading prose and cut at the first balanced
   * `{…}` / `[…]` so commentary around a payload does not fail the parse.
   * Disable for whole-file `.json` documents where leading junk is an error.
   */
  extractFromProse?: boolean;
  /**
   * Reject repairs whose root is not an object (tool-call arguments) or not
   * an object/array (JSON documents). Bare prose must not become a JSON string.
   */
  expectRoot?: "any" | "object" | "container";
}

/** One strict parse of `text`; undefined when it is not JSON, a failure when its root is the wrong kind. */
function attemptParse(
  text: string,
  expectRoot: ParseJsonLenientOptions["expectRoot"],
  facts: { repaired: boolean; notes: string[]; site: string }
): JsonRepairResult | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    noteSuppressedError(facts.site, error, "probe");
    return undefined;
  }
  if (!rootMatches(value, expectRoot)) {
    return { ok: false, error: `JSON root must be ${expectRoot ?? "any"}` };
  }
  return { ok: true, value, text, repaired: facts.repaired, notes: facts.notes };
}

/**
 * Structural repair through `jsonrepair`, then the schema-guided salvage for
 * write-shaped tool args when it throws.
 */
function repairStructurally(
  candidate: string,
  original: string,
  notes: string[],
  expectRoot: ParseJsonLenientOptions["expectRoot"]
): JsonRepairResult {
  // jsonrepair treats bare fragments such as `{ this is not json` as an
  // object with a quoted key and null value. That is a lossy interpretation,
  // not a tool-argument repair, and it prevents transport recovery from
  // escalating to the next dialect. A malformed object must at least contain
  // a key/value separator before structural repair is trusted.
  if (expectRoot === "object" && candidate.trim().startsWith("{") && !candidate.includes(":")) {
    return { ok: false, error: "object has no key/value separator" };
  }

  try {
    const repairedText = jsonrepair(candidate);
    const value: unknown = JSON.parse(repairedText);
    if (!rootMatches(value, expectRoot)) {
      return { ok: false, error: `JSON root must be ${expectRoot ?? "any"}` };
    }
    notes.push("jsonrepair");
    return { ok: true, value, text: repairedText, repaired: true, notes };
  } catch (error) {
    // Schema-guided last resort for write-shaped tool args. jsonrepair (and
    // Python json_repair) still mis-parse unescaped quotes in huge CSS/HTML/JS
    // `content` fields (`font-family: "Inter"`). Salvaging the string field as
    // raw file bytes keeps the already-generated oneshot instead of wasting
    // the turn. Not used for document writes (`expectRoot: "container"`).
    if (expectRoot !== "container") {
      const salvaged = salvageWriteShapedJson(original);
      if (salvaged.ok) {
        return { ...salvaged, notes: [...notes, ...salvaged.notes] };
      }
    }
    return { ok: false, error: unknownErrorMessage(error) };
  }
}

/**
 * Parse JSON with a single repair path. Prefer this over ad-hoc JSON.parse +
 * local regex fixes at call sites.
 */
export function parseJsonLenient(raw: string, options?: ParseJsonLenientOptions): JsonRepairResult {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) {
    return { ok: false, error: "empty input" };
  }
  const expectRoot = options?.expectRoot;

  const strict = attemptParse(trimmed, expectRoot, {
    repaired: false,
    notes: [],
    site: "json-repair.parseJsonLenient#1"
  });
  if (strict) return strict;

  const notes: string[] = [];
  let candidate = trimmed;

  if (options?.extractFromProse !== false) {
    const extracted = extractJsonCandidate(candidate);
    if (extracted !== candidate) {
      candidate = extracted;
      notes.push("extract_json_candidate");
    }
  }

  const preflighted = applyToolArgPreflight(candidate);
  if (preflighted !== candidate) {
    candidate = preflighted;
    notes.push("tool_arg_preflight");
  }

  const prepared = attemptParse(candidate, expectRoot, {
    repaired: true,
    notes,
    site: "json-repair.parseJsonLenient#2"
  });
  if (prepared) return prepared;

  const withoutStray = dropStrayCloser(candidate);
  if (withoutStray !== undefined) {
    const stripped = attemptParse(withoutStray, expectRoot, {
      repaired: true,
      notes: [...notes, "drop_stray_closer"],
      site: "json-repair.parseJsonLenient#3"
    });
    if (stripped) return stripped;
  }

  return repairStructurally(candidate, trimmed, notes, expectRoot);
}

/**
 * Return repaired JSON text, or null when repair cannot produce valid JSON.
 * Tool-call arguments default to an object root.
 */
export function repairJsonText(raw: string, options?: ParseJsonLenientOptions): string | null {
  const result = parseJsonLenient(raw, {
    extractFromProse: true,
    expectRoot: "object",
    ...options
  });
  return result.ok ? result.text : null;
}

/**
 * Best-effort string rewrite for nested stringified fields. Always returns a
 * string (may still be invalid JSON) so coerce paths can fall back gracefully.
 */
export function repairJsonLikeToolString(raw: string): string {
  const result = parseJsonLenient(raw, { extractFromProse: true });
  if (result.ok) return result.text;
  return applyToolArgPreflight(raw.trim());
}

/**
 * Blank out `//` and block comments and trailing commas (outside strings),
 * keeping every other byte and the offsets. The result is strict JSON exactly
 * when the text is JSONC (tsconfig, .vscode/settings, .eslintrc). `first` is
 * the offset and kind of the earliest comment or trailing comma.
 */
function blankJsoncExtras(text: string): {
  text: string;
  first?: { index: number; what: "comment" | "trailing comma" };
} {
  const out = text.split("");
  let first: { index: number; what: "comment" | "trailing comma" } | undefined;
  const note = (index: number, what: "comment" | "trailing comma") => {
    if (!first || index < first.index) first = { index, what };
  };
  const blank = (from: number, to: number) => {
    for (let k = from; k < to; k++) if (out[k] !== "\n" && out[k] !== "\r") out[k] = " ";
  };
  let lastComma = -1;
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === '"') {
      i++;
      while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
      i++;
      lastComma = -1;
    } else if (ch === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      note(i, "comment");
      const line = text[i + 1] === "/";
      const stop = line ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
      const to = stop < 0 ? text.length : line ? stop : stop + 2;
      blank(i, to);
      i = to;
    } else {
      if (ch === ",") lastComma = i;
      else if ((ch === "}" || ch === "]") && lastComma >= 0) {
        note(lastComma, "trailing comma");
        out[lastComma] = " ";
      }
      if (ch !== " " && ch !== "\t" && ch !== "\n" && ch !== "\r" && ch !== ",") lastComma = -1;
      i++;
    }
  }
  return { text: out.join(""), ...(first ? { first } : {}) };
}

export type JsonKind =
  | { kind: "strict" }
  | { kind: "jsonc"; found: string }
  | { kind: "neither"; error: string };

/**
 * The one three-way answer: strict JSON, JSONC (only comments and trailing
 * commas keep it from strict), or neither. `found` names the first extra with
 * its line.
 */
export function classifyJson(text: string): JsonKind {
  try {
    JSON.parse(text);
    return { kind: "strict" };
  } catch (strictError) {
    const blanked = blankJsoncExtras(text);
    try {
      JSON.parse(blanked.text);
    } catch (error) {
      noteSuppressedError("json-repair.classifyJson", error, "probe");
      return { kind: "neither", error: unknownErrorMessage(strictError) };
    }
    if (!blanked.first) return { kind: "neither", error: unknownErrorMessage(strictError) };
    const line = text.slice(0, blanked.first.index).split("\n").length;
    return { kind: "jsonc", found: `${blanked.first.what} at line ${line}` };
  }
}

/** True when the text is valid JSON, or JSON that only comments and trailing commas keep from strict. */
export function isJsonOrJsonc(text: string): boolean {
  return classifyJson(text).kind !== "neither";
}

/**
 * For `.json` workspace writes: text that is valid JSON or JSONC is returned
 * byte for byte. Anything else that is repairable is returned repaired, with a
 * note. Intentionally does not strip leading prose — a JSON file with a prose
 * prefix stays a soft structure issue.
 */
export function prepareJsonDocumentWrite(content: string): {
  content: string;
  repaired: boolean;
  note?: string;
} {
  if (!content.trim() || isJsonOrJsonc(content)) return { content, repaired: false };

  const result = parseJsonLenient(content, {
    extractFromProse: false,
    expectRoot: "container"
  });
  if (!result.ok || !result.repaired) {
    return { content, repaired: false };
  }

  // Prefer stable pretty output only when the original looked multi-line;
  // keep compact when the model emitted a single line.
  const looksMultiline = /\r?\n/.test(content);
  const next = looksMultiline ? `${JSON.stringify(result.value, null, 2)}\n` : result.text;

  return {
    content: next,
    repaired: true,
    note: `JSON was invalid and repaired (${result.notes.join(", ") || "syntax"})`
  };
}

function rootMatches(
  value: unknown,
  expectRoot: ParseJsonLenientOptions["expectRoot"] | undefined
): boolean {
  if (!expectRoot || expectRoot === "any") return true;
  if (expectRoot === "object") {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }
  // container
  return Array.isArray(value) || (Boolean(value) && typeof value === "object");
}

/** Near-JSON fixes that need no knowledge of the schema they repair. */
function applyToolArgPreflight(raw: string): string {
  return (
    raw
      // Python-style \U escapes are common in local model output but invalid JSON.
      .replace(/\\U([0-9a-fA-F]{8})/g, (_match, hex: string) => {
        const codePoint = Number.parseInt(hex, 16);
        return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : "";
      })
      .replace(/\\U([0-9a-fA-F]{4})/g, "\\u$1")
      // A backslash that starts no valid escape (`\q`, `\u207²`) stays as a
      // literal backslash. Valid pairs are consumed first, so `\\u12` (an
      // escaped backslash, then text) is left alone.
      .replace(/\\(["\\/bfnrt]|u[0-9a-fA-F]{4})|\\/g, (pair: string, valid?: string) =>
        valid ? pair : "\\\\"
      )
      // Spreadsheet rows sometimes arrive as {"A","B"} instead of ["A","B"].
      .replace(
        /\{\s*"([^"\\]*(?:\\.[^"\\]*)*)"\s*,\s*"([^"\\]*(?:\\.[^"\\]*)*)"\s*\}/g,
        '["$1","$2"]'
      )
  );
}

/**
 * The text without its first closing bracket that does not close the innermost
 * open one (`]]]` where two were meant), or undefined when there is none.
 * jsonrepair reads such a closer as the end of a shorter structure and fails on
 * what follows; the caller accepts the cut only when the rest then parses.
 */
function dropStrayCloser(text: string): string | undefined {
  const stack: string[] = [];
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") {
      if (stack[stack.length - 1] === ch) stack.pop();
      else return text.slice(0, i) + text.slice(i + 1);
    }
  }
  return undefined;
}

/**
 * Drop leading prose and cut at the end of the first balanced object/array.
 * Falls back to "from first brace to end" when the structure is truncated.
 */
function extractJsonCandidate(raw: string): string {
  const startObj = raw.indexOf("{");
  const startArr = raw.indexOf("[");
  let start = -1;
  if (startObj < 0) start = startArr;
  else if (startArr < 0) start = startObj;
  else start = Math.min(startObj, startArr);
  if (start < 0) return raw;

  const fromStart = raw.slice(start);
  const end = findBalancedJsonEnd(fromStart);
  if (end >= 0) return fromStart.slice(0, end + 1);
  return fromStart;
}

/** Index of the closing `}` / `]` that balances the opening char, or -1 if open. */
function findBalancedJsonEnd(s: string): number {
  if (!s) return -1;
  const open = s[0];
  if (open !== "{" && open !== "[") return -1;
  const close = open === "{" ? "}" : "]";
  const stack: string[] = [close];
  let inString = false;
  let escaped = false;

  for (let i = 1; i < s.length; i++) {
    const ch = s[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") {
      const expected = stack.pop();
      if (expected !== ch) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

/** Free-form file-body fields on write tools — unescaped quotes live here. */
const WRITE_SHAPED_STRING_FIELDS = ["content", "html", "body", "new_string"] as const;

/**
 * Last-resort salvage when jsonrepair cannot parse write-tool arguments.
 * Treats the primary string field as raw file bytes instead of JSON, so a
 * oneshot CSS/HTML dump with interior `"` still lands.
 */
function salvageWriteShapedJson(raw: string): JsonRepairResult {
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
