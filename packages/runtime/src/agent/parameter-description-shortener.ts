/**
 * Parameter-description shortening for the frozen tool wire. Every parameter keeps a short description — the field names alone
 * (`view`, `mode`, `intent`, `anchor_line`) do not say what they do — so the
 * first sentence survives, capped at {@link PARAMETER_DESCRIPTION_MAX_CHARS}.
 *
 * "First sentence" is not a regex split at `.`: `e.g.` / `i.e.` / `vs.` end
 * no sentence, and a period inside parentheses, brackets, quotes or backticks
 * (`(e.g. a date)`, `'a.b'`) does not either. When the sentence is too
 * long, the example is worth more than generic words: parenthetical asides go
 * first, then a list example keeps its first item, and only then a word cut —
 * which never leaves a dangling `e.g.`, `:` or `,`, nor an unclosed group.
 */
import { truncate } from "../utils/text-utils.js";

export const PARAMETER_DESCRIPTION_MAX_CHARS = 80;

/** Abbreviations whose period never ends a sentence. */
const NON_TERMINAL_ABBREVIATIONS = new Set([
  "e.g",
  "i.e",
  "vs",
  "cf",
  "incl",
  "approx",
  "esp",
  "resp"
]);
/** Ends a sentence only when the next word starts uppercase. */
const SOFT_ABBREVIATIONS = new Set(["etc"]);

const OPENERS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const SYMMETRIC_QUOTES = new Set(['"', "`"]);

const EXAMPLE_MARKER_RE = /(?:,\s*|\s*\(|\s+)(?:e\.g\.|i\.e\.),?\s/;
/** Each character belongs to one alternative only (`(e.g.,` = `(`, `e.g.`, `,`): MCP servers write these texts. */
const DANGLING_TAIL_RE =
  /(?:[\s,;:(–—-]|\b(?:e\.g|i\.e)\.?|\b(?:and|or|the|a|an|to|of|for|with)\b)+$/i;

function wordBefore(text: string, index: number): string {
  let start = index;
  while (start > 0 && /[A-Za-z.]/.test(text[start - 1]!)) start--;
  return text.slice(start, index).toLowerCase();
}

/** Index just past the first sentence-ending punctuation at depth 0. */
function firstSentenceEnd(text: string): number {
  const stack: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const top = stack[stack.length - 1];
    if (top && SYMMETRIC_QUOTES.has(top)) {
      if (ch === top) stack.pop();
      continue;
    }
    if (SYMMETRIC_QUOTES.has(ch)) {
      stack.push(ch);
      continue;
    }
    if (OPENERS[ch]) {
      stack.push(OPENERS[ch]);
      continue;
    }
    if (ch === top) {
      stack.pop();
      continue;
    }
    if (stack.length > 0 || !".!?".includes(ch)) continue;
    const next = text[i + 1];
    if (next !== undefined && !/\s/.test(next)) continue;
    if (ch === ".") {
      const word = wordBefore(text, i);
      if (NON_TERMINAL_ABBREVIATIONS.has(word)) continue;
      if (SOFT_ABBREVIATIONS.has(word)) {
        const following = text.slice(i + 1).trimStart()[0];
        if (!following || following !== following.toUpperCase() || !/[A-Z]/.test(following))
          continue;
      }
    }
    return i + 1;
  }
  return text.length;
}

/** True when every bracket and quote/backtick in `text` is closed. */
export function hasBalancedGroups(text: string): boolean {
  const stack: string[] = [];
  for (const ch of text) {
    const top = stack[stack.length - 1];
    if (top && SYMMETRIC_QUOTES.has(top)) {
      if (ch === top) stack.pop();
      continue;
    }
    if (SYMMETRIC_QUOTES.has(ch)) stack.push(ch);
    else if (OPENERS[ch]) stack.push(OPENERS[ch]);
    else if (ch === ")" || ch === "]" || ch === "}") {
      if (top !== ch) return false;
      stack.pop();
    }
  }
  return stack.length === 0;
}

/**
 * Drop prose parenthetical asides that carry no example: a `(` preceded by a
 * space, outside quotes/backticks (`$NAME($$$ARGS)` is code, not an aside).
 */
function withoutAsides(text: string): string {
  let out = "";
  let quote: string | undefined;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === quote) quote = undefined;
      out += ch;
      continue;
    }
    if (SYMMETRIC_QUOTES.has(ch) || (ch === "'" && !/\w/.test(text[i - 1] ?? ""))) {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === "(" && text[i - 1] === " ") {
      const close = text.indexOf(")", i);
      const inner = close > i ? text.slice(i + 1, close) : "";
      if (close > i && !inner.includes("(") && !/\b(?:e\.g|i\.e)\./.test(inner)) {
        out = out.replace(/\s+$/, "");
        i = close;
        continue;
      }
    }
    out += ch;
  }
  return out.replace(/\s+([,.;:])(?=\s|$)/g, "$1").trim();
}

/** Keep only the first item of a list example (`e.g. a, b, c` → `e.g. a`). */
function withFirstExampleItem(text: string): string {
  const match = EXAMPLE_MARKER_RE.exec(text);
  if (!match) return text;
  const head = text.slice(0, match.index);
  const markerEnd = match.index + match[0].length;
  const opensParen = match[0].includes("(");
  let example = text.slice(markerEnd);
  const close = opensParen ? example.lastIndexOf(")") : -1;
  if (close >= 0) example = example.slice(0, close);
  example = example.replace(/[.;]\s*$/, "");
  const firstItem = splitTopLevelList(example)[0]?.trim() ?? example;
  return `${head}${match[0]}${firstItem}${opensParen ? ")" : ""}.`;
}

function splitTopLevelList(text: string): string[] {
  const items: string[] = [];
  const stack: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const top = stack[stack.length - 1];
    if (top && SYMMETRIC_QUOTES.has(top)) {
      if (ch === top) stack.pop();
      continue;
    }
    if (SYMMETRIC_QUOTES.has(ch) || ch === "'") {
      if (ch === "'") {
        const close = text.indexOf("'", i + 1);
        if (close > i) i = close;
        continue;
      }
      stack.push(ch);
      continue;
    }
    if (OPENERS[ch]) stack.push(OPENERS[ch]);
    else if (ch === top) stack.pop();
    else if (stack.length === 0) {
      if (ch === ",") {
        items.push(text.slice(start, i));
        start = i + 1;
      } else if (text.startsWith(" or ", i)) {
        items.push(text.slice(start, i));
        start = i + 4;
        i += 3;
      }
    }
  }
  items.push(text.slice(start));
  return items.filter((item) => item.trim());
}

/** Word-boundary cut that never ends on a marker, separator or open group. */
function wordCut(text: string, max: number): string {
  let cut = truncate(text, max - 1, "");
  const space = cut.lastIndexOf(" ");
  if (space > max * 0.6) cut = cut.slice(0, space);
  for (let guard = 0; guard < 8; guard++) {
    const trimmed = cut.replace(DANGLING_TAIL_RE, "");
    if (hasBalancedGroups(trimmed)) {
      cut = trimmed;
      break;
    }
    const open = lastUnclosedGroupStart(trimmed);
    cut = open >= 0 ? trimmed.slice(0, open) : trimmed;
  }
  return `${cut.replace(DANGLING_TAIL_RE, "")}…`;
}

function lastUnclosedGroupStart(text: string): number {
  const stack: Array<{ close: string; at: number }> = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const top = stack[stack.length - 1];
    if (top && SYMMETRIC_QUOTES.has(top.close)) {
      if (ch === top.close) stack.pop();
      continue;
    }
    if (SYMMETRIC_QUOTES.has(ch)) stack.push({ close: ch, at: i });
    else if (OPENERS[ch]) stack.push({ close: OPENERS[ch], at: i });
    else if (top && ch === top.close) stack.pop();
  }
  return stack[0]?.at ?? -1;
}

export function shortenParameterDescription(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  const first = trimmed.slice(0, firstSentenceEnd(trimmed)).trim();
  const max = PARAMETER_DESCRIPTION_MAX_CHARS;
  if (first.length <= max) return first;
  const lean = withoutAsides(first);
  if (lean.length <= max) return lean;
  const oneExample = withFirstExampleItem(lean);
  if (oneExample.length <= max && hasBalancedGroups(oneExample)) return oneExample;
  return wordCut(lean, max);
}
