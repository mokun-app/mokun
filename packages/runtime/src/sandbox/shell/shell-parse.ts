/**
 * The one reader of shell syntax: a tree-sitter-bash parse of a command string,
 * flattened into the structure every shell policy needs — execution units and
 * their connectors, dequoted words with roles, redirects, here-documents and
 * the constructs that nest a command inside another (substitutions, subshells).
 *
 * Commands run under zsh and the grammar is bash. A tree with an error node,
 * a parser that did not load and a parser that threw all yield `ok: false`
 * with no units: callers treat the whole text as one opaque command that may
 * run anything, so a parse failure never reads as harmless.
 */

import { Parser, type Language, type Node } from "web-tree-sitter";
import { loadGrammarLanguage } from "../../symbols/language-parser.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { childNodes } from "./shell-dequote.js";
import { wordsOf } from "./shell-parse-words.js";
import { visit, scan } from "./shell-parse-units.js";

export type ShellRole = "assign" | "name" | "arg" | "redirect" | "target" | "operator";

export interface ShellWord {
  text: string;
  /** Unquoted `$`, backtick, glob or brace expansion — the run-time text is unknown. */
  expands: boolean;
  role: ShellRole;
  /** Offsets of the word in the parsed text. */
  start: number;
  end: number;
}

export type ShellConnector = ";" | "&&" | "||" | "&" | "|" | "|&" | "\n";

/** One piece of text the shell executes: a simple command, or the header of a compound one. */
export interface ShellUnit {
  text: string;
  start: number;
  end: number;
  /** How the unit joins the one before it (null for the first). */
  connector: ShellConnector | null;
  /** Units joined by `|` / `|&` share a pipeline id. */
  pipeline: number;
  kind: "command" | "header" | "redirect" | "heredoc-line";
  words: ShellWord[];
}

export interface ShellRedirect {
  operator: string;
  /** File written or read; absent for a descriptor duplication (`2>&1`, `>&-`). */
  target?: string | undefined;
}

/** A construct that runs a command inside another one. */
export interface ShellNest {
  kind: "command" | "process" | "arithmetic" | "subshell" | "group";
  /** Inner command text; empty for arithmetic. */
  body: string;
}

export interface ShellParse {
  source: string;
  ok: boolean;
  units: ShellUnit[];
  /** Every word of the text in order, operators and redirect words included. */
  words: ShellWord[];
  /** Outermost nests: bodies of substitutions are parsed on their own. */
  nests: ShellNest[];
  /** Every file redirect, at any depth. */
  redirects: ShellRedirect[];
  /** Here-documents: the body range to cut, its text, and the commands that read it. */
  heredocs: Array<{ from: number; to: number; body: string; hosts: string[] }>;
}

const OPAQUE = (source: string): ShellParse => ({
  source,
  ok: false,
  units: [],
  words: [],
  nests: [],
  redirects: [],
  heredocs: []
});

/**
 * The shipped bash grammar imports `isalpha`, which the runtime does not
 * export, so parsing a `case` or `[[ ]]` traps. `iswalpha` is the same
 * function for the characters the scanner asks about; the import is renamed
 * in the binary before it loads.
 */
function renameWasmImport(wasm: Uint8Array, from: string, to: string): Uint8Array {
  const name = (text: string) => Buffer.from([text.length, ...Buffer.from(text)]);
  const uleb = (value: number) => {
    const out: number[] = [];
    do {
      out.push((value & 0x7f) | (value > 0x7f ? 0x80 : 0));
      value >>>= 7;
    } while (value);
    return Buffer.from(out);
  };
  const bytes = Buffer.from(wasm);
  for (let at = 8; at < bytes.length;) {
    let size = 0;
    let start = at + 1;
    for (let shift = 0, byte = 0x80; byte & 0x80; shift += 7) {
      byte = bytes[start++]!;
      size |= (byte & 0x7f) << shift;
    }
    const end = start + size;
    if (bytes[at] === 2) {
      const body = bytes.subarray(start, end);
      const found = body.indexOf(name(from));
      if (found < 0) return wasm;
      const patched = Buffer.concat([
        body.subarray(0, found),
        name(to),
        body.subarray(found + from.length + 1)
      ]);
      return Buffer.concat([
        bytes.subarray(0, at + 1),
        uleb(patched.length),
        patched,
        bytes.subarray(end)
      ]);
    }
    at = end;
  }
  return wasm;
}

let language: Language | null = null;
let parser: Parser | null = null;
try {
  language = await loadGrammarLanguage("bash", (wasm) =>
    renameWasmImport(wasm, "isalpha", "iswalpha")
  );
  parser = new Parser();
  parser.setLanguage(language);
} catch (error) {
  noteSuppressedError("shell-parse.load", error, "best-effort");
}
const WRITE_OPERATOR = /^(?:>>?|>\||&>>?|>&|<>)$/;

/** `\<newline>` between two word characters joins them in the shell; the grammar reads two words. */
const JOINED_CONTINUATION = /(?<=[^\s\\])\\\n(?=\S)/g;

/** Nodes that end at a line break unless a backslash carries them over it. */
const ONE_LINE_NODES = [
  "command",
  "redirected_statement",
  "file_redirect",
  "herestring_redirect",
  "declaration_command",
  "unset_command",
  "variable_assignments"
];

/**
 * After a pipeline of three or more commands the grammar can read the next
 * line as more words of the last one (`a | b | c⏎d 2>f | e`). The same text
 * with a `;` at every such break: it means the same and is read right.
 * Comments are blanked first, since a `;` behind one would be part of it.
 */
function withSwallowedBreaksMarked(root: Node, source: string): string {
  let plain = source;
  for (const note of root.descendantsOfType("comment")) {
    const blank = " ".repeat(note!.endIndex - note!.startIndex);
    plain = plain.slice(0, note!.startIndex) + blank + plain.slice(note!.endIndex);
  }
  const breaks = new Set<number>();
  for (const node of root.descendantsOfType(ONE_LINE_NODES)) {
    const kids = childNodes(node!).filter((kid) => kid.type !== "comment");
    for (const [i, next] of kids.entries()) {
      const before = kids[i - 1];
      if (!before || before.type === "heredoc_redirect") continue;
      const gap = plain.slice(before.endIndex, next.startIndex).replaceAll("\\\n", "  ");
      const at = gap.indexOf("\n");
      if (at >= 0) breaks.add(before.endIndex + at);
    }
  }
  if (breaks.size === 0) return source;
  for (const at of breaks) plain = `${plain.slice(0, at)};${plain.slice(at + 1)}`;
  return plain;
}

/** A here-document the grammar reads past its closing line: what follows is lost in it. */
function runsPastItsEnd(heredoc: Node): boolean {
  const kids = childNodes(heredoc);
  const textOf = (type: string) => kids.find((kid) => kid.type === type)?.text ?? "";
  if (textOf("heredoc_end") !== "") return false;
  const close = textOf("heredoc_start").replace(/['"\\]/g, "");
  const body = textOf("heredoc_body").split("\n");
  return body.some((line) => line.replace(/^\t+/, "") === close);
}

function build(source: string, flattened = false): ShellParse {
  if (!source.trim()) return { ...OPAQUE(source), ok: true };
  if (!parser) return OPAQUE(source);
  let tree;
  try {
    tree = parser.parse(source);
  } catch (error) {
    noteSuppressedError("shell-parse.parse", error, "best-effort");
    parser.delete();
    parser = new Parser();
    parser.setLanguage(language);
    return OPAQUE(source);
  }
  if (!tree) return OPAQUE(source);
  try {
    const root = tree.rootNode;
    if (root.hasError) return OPAQUE(source);
    if (root.descendantsOfType("heredoc_redirect").some((node) => runsPastItsEnd(node!))) {
      return OPAQUE(source);
    }
    if (!flattened && new RegExp(JOINED_CONTINUATION).test(source)) {
      const literal = root
        .descendantsOfType(["raw_string", "ansi_c_string", "heredoc_body"])
        .map((n) => [n!.startIndex, n!.endIndex] as const);
      const joined = source.replace(JOINED_CONTINUATION, (match, at: number) =>
        literal.some(([from, to]) => at >= from && at < to) ? match : ""
      );
      return build(joined, true);
    }
    const marked = withSwallowedBreaksMarked(root, source);
    if (marked !== source) return { ...build(marked, true), source };
    const parse: ShellParse = { ...OPAQUE(source), ok: true };
    parse.words = wordsOf(root);
    visit(root, { source, parse }, null);
    scan(root, parse, 0);
    return parse.ok ? parse : OPAQUE(source);
  } finally {
    tree.delete();
  }
}

const MEMO_LIMIT = 256; // @provenance cap
const memo = new Map<string, ShellParse>();

/** Parse a shell command string; memoized, so repeated policy passes cost one parse. */
export function parseShell(source: string): ShellParse {
  const hit = memo.get(source);
  if (hit) return hit;
  const parse = build(source);
  if (memo.size >= MEMO_LIMIT) memo.delete(memo.keys().next().value!);
  memo.set(source, parse);
  return parse;
}

/** True when `operator` writes to its target (`>`, `>>`, `>|`, `&>`, `>&`, `<>`). */
export function isWriteRedirect(operator: string): boolean {
  return WRITE_OPERATOR.test(operator.replace(/^\d+/, ""));
}

/** Words of text the parser rejected: whitespace-split, quote characters dropped, flagged when they hold an expansion character. */
export function looseWords(text: string): ShellWord[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((raw, i) => {
      const word = raw.replace(/['"]/g, "");
      return { text: word, expands: /[$`*?[{\\]/.test(raw), role: "arg", start: i, end: i };
    });
}
