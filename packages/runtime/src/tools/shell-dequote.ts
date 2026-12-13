/**
 * The text of one shell word as the shell reads it: quotes removed, backslashes
 * applied, `$'…'` decoded, `\<newline>` joined. `r\m`, `"r"m`, `$'\x72m'` and
 * `r\<newline>m` are all `rm`. A word the shell would still rewrite before
 * running it (`$` / backtick expansion, globs, brace expansion) is `dynamic`:
 * its run-time text is unknown, so it can be flagged but never compared.
 */

import type { Node } from "web-tree-sitter";

/** Children of a syntax node; the binding types a child as nullable. */
export function childNodes(node: Node): Node[] {
  return node.children.filter((child): child is Node => child !== null);
}

export interface Dequoted {
  text: string;
  /** Unquoted, unescaped characters — what a glob or brace pattern is matched against. */
  unquoted: string;
  /** `$` or backtick expansion somewhere in the word. */
  dynamic: boolean;
}

const ANSI_C_SIMPLE: Readonly<Record<string, string>> = {
  a: "\x07",
  b: "\b",
  e: "\x1b",
  E: "\x1b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
  "\\": "\\",
  "'": "'",
  '"': '"',
  "?": "?"
};

/** Decode one `$'…'` escape at `s[i]` (just after the backslash). */
function decodeAnsiC(s: string, i: number): { text: string; next: number } {
  const ch = s[i] ?? "";
  const simple = ANSI_C_SIMPLE[ch];
  if (simple !== undefined) return { text: simple, next: i + 1 };
  const width = ch === "x" ? 2 : ch === "u" ? 4 : ch === "U" ? 8 : 0;
  if (width > 0) {
    const run = /^[0-9A-Fa-f]*/.exec(s.slice(i + 1, i + 1 + width))![0];
    if (!run) return { text: `\\${ch}`, next: i + 1 };
    return { text: String.fromCodePoint(parseInt(run, 16)), next: i + 1 + run.length };
  }
  if (/[0-7]/.test(ch)) {
    const run = /^[0-7]{1,3}/.exec(s.slice(i))![0];
    return { text: String.fromCharCode(parseInt(run, 8) & 0xff), next: i + run.length };
  }
  if (ch === "c" && s[i + 1] !== undefined) {
    return { text: String.fromCharCode(s.charCodeAt(i + 1) & 0x1f), next: i + 2 };
  }
  return { text: `\\${ch}`, next: i + 1 };
}

function ansiC(body: string): string {
  let out = "";
  for (let i = 0; i < body.length; ) {
    if (body[i] === "\\") {
      const decoded = decodeAnsiC(body, i + 1);
      out += decoded.text;
      i = decoded.next;
    } else {
      out += body[i++];
    }
  }
  return out;
}

/** Unquoted: a backslash makes the next character literal; `\<newline>` vanishes. */
const bareText = (s: string): string =>
  s.replace(/\\([\s\S])/g, (_, c: string) => (c === "\n" ? "" : c));

/** Inside `"…"` a backslash escapes only these; before anything else it stays. */
const doubleQuotedText = (s: string): string =>
  s.replace(/\\([$`"\\\n])/g, (_, c: string) => (c === "\n" ? "" : c));

const EXPANSIONS = new Set(
  "simple_expansion expansion command_substitution process_substitution arithmetic_expansion".split(
    " "
  )
);

/** Child nodes of a `"…"` string between its delimiters, literal gaps included. */
function stringParts(node: Node): Dequoted {
  const raw = node.text;
  const open = raw.startsWith("$") ? 2 : 1;
  let pos = open;
  let text = "";
  let dynamic = false;
  const literal = (to: number) => {
    text += doubleQuotedText(raw.slice(pos, to));
    pos = to;
  };
  for (const child of childNodes(node)) {
    const from = child.startIndex - node.startIndex;
    if (from < open || child.endIndex - node.startIndex > raw.length - 1) continue;
    literal(from);
    if (child.type !== "string_content") {
      text += child.text;
      dynamic = true;
    } else text += doubleQuotedText(child.text);
    pos = child.endIndex - node.startIndex;
  }
  literal(raw.length - 1);
  return { text, unquoted: "", dynamic };
}

/** Dequote a word-like syntax node. */
export function dequote(node: Node): Dequoted {
  switch (node.type) {
    case "raw_string":
      return { text: node.text.slice(1, -1), unquoted: "", dynamic: false };
    case "ansi_c_string":
      return { text: ansiC(node.text.slice(2, -1)), unquoted: "", dynamic: false };
    case "string":
    case "translated_string":
      return stringParts(node);
    case "concatenation": {
      const parts = childNodes(node).map((part) => dequote(part));
      return {
        text: parts.map((part) => part.text).join(""),
        unquoted: parts.map((part) => part.unquoted).join(""),
        dynamic: parts.some((part) => part.dynamic)
      };
    }
    default: {
      if (EXPANSIONS.has(node.type)) return { text: node.text, unquoted: "", dynamic: true };
      const raw = node.text;
      const unquoted = raw.replace(/\\[\s\S]/g, "");
      return { text: bareText(raw), unquoted, dynamic: /[$`]/.test(unquoted) };
    }
  }
}

/** Glob or brace pattern in the unquoted part of a word (`[`, `]]`, `{`, `}` alone are not). */
export function isGlobOrBrace(unquoted: string): boolean {
  if (unquoted === "[" || unquoted === "[[" || unquoted === "]]") return false;
  if (unquoted === "{" || unquoted === "}") return false;
  return (
    /[*?]/.test(unquoted) ||
    /\[[^\]]*\]/.test(unquoted) ||
    /\{[^}]*(?:,|\.\.)[^}]*\}/.test(unquoted)
  );
}

/** Node types that are one word. */
export const WORD_NODES = new Set([
  ..."word number raw_string ansi_c_string string translated_string concatenation variable_name test_operator extglob_pattern regex brace_expression".split(
    " "
  ),
  ...EXPANSIONS
]);
