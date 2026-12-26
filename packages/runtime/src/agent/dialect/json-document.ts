/**
 * Whole JSON documents on disk: the strict / JSONC / neither answer and the
 * repair applied to a `.json` write.
 */

import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { parseJsonLenient } from "./json-repair.js";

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
  { kind: "strict" } | { kind: "jsonc"; found: string } | { kind: "neither"; error: string };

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
      noteSuppressedError("json-document.classifyJson", error, "probe");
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
