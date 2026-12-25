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
import { WORD_NODES, childNodes, dequote, isGlobOrBrace } from "./shell-dequote.js";
import { trimTrailing } from "../../utils/char-trim.js";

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

const STATEMENTS = new Set(
  "command pipeline list redirected_statement subshell compound_statement negated_command test_command declaration_command unset_command variable_assignment variable_assignments for_statement c_style_for_statement while_statement if_statement case_statement case_item function_definition do_group else_clause elif_clause".split(
    " "
  )
);
/** Statement containers whose text before the first statement is a header (`for x in a`). */
const COMPOUND = new Set(
  "for_statement c_style_for_statement while_statement if_statement case_statement function_definition".split(
    " "
  )
);
const CONNECTOR_TOKENS = new Set([";", "&", ";;", "|", "|&", "&&", "||"]);
const REDIRECTS = new Set("file_redirect herestring_redirect heredoc_redirect".split(" "));
const WRITE_OPERATOR = /^(?:>>?|>\||&>>?|>&|<>)$/;

type Tokens = { out: ShellWord[]; statements: boolean };

function word(node: Node, role: ShellRole): ShellWord {
  const text = dequote(node);
  return {
    text: text.text,
    // zsh expands a leading `=` in a command name to the program's path (`=rm`).
    expands:
      text.dynamic ||
      isGlobOrBrace(text.unquoted) ||
      (role === "name" && text.text.startsWith("=")),
    role,
    start: node.startIndex,
    end: node.endIndex
  };
}

/** `NAME=value` with the value dequoted. */
function assignment(node: Node): ShellWord {
  const value = node.childForFieldName("value");
  const name = childNodes(node)[0]?.text ?? "";
  const text = value ? dequote(value) : undefined;
  return {
    text: `${name}=${text?.text ?? ""}`,
    expands: text?.dynamic ?? false,
    role: "assign",
    start: node.startIndex,
    end: node.endIndex
  };
}

function operator(node: Node, text = node.text, role: ShellRole = "operator"): ShellWord {
  return { text, expands: false, role, start: node.startIndex, end: node.endIndex };
}

function redirectTokens(node: Node, t: Tokens): void {
  const kids = childNodes(node).filter((c) => c.type !== "comment");
  const dest = kids.find((c) => c.isNamed && c.type !== "file_descriptor");
  const op = kids.find((c) => !c.isNamed);
  const fd = kids.find((c) => c.type === "file_descriptor");
  const opText = `${fd?.text ?? ""}${op?.text ?? ""}`;
  if (op && /&$/.test(op.text) && dest && /^(?:\d+|-)$/.test(dest.text)) {
    t.out.push(operator(node, `${opText}${dest.text}`, "redirect"));
    return;
  }
  if (op) t.out.push(operator(op, opText, "redirect"));
  if (dest) t.out.push(word(dest, "target"));
}

/**
 * Words that touch are one word to the shell (`"a"b`), but the grammar can end
 * a word at a quote; the joined text is not comparable, so it expands.
 */
function joinTouching(words: ShellWord[]): ShellWord[] {
  const out: ShellWord[] = [];
  for (const word of words) {
    const prev = out.at(-1);
    const plain = (w: ShellWord) => w.role === "name" || w.role === "arg";
    if (prev && plain(prev) && plain(word) && prev.end === word.start) {
      out[out.length - 1] = { ...prev, text: prev.text + word.text, expands: true, end: word.end };
    } else out.push(word);
  }
  return out;
}

function tokens(node: Node, t: Tokens, role: ShellRole = "arg"): void {
  if (!node.isNamed) {
    if (node.text) t.out.push(operator(node, node.text, role === "name" ? "name" : "operator"));
    return;
  }
  const type = node.type;
  if (type === "comment" || type === "heredoc_body" || type === "heredoc_end") return;
  if (WORD_NODES.has(type)) t.out.push(word(node, role));
  else if (type === "variable_assignment") t.out.push(assignment(node));
  else if (type === "file_redirect" || type === "herestring_redirect") redirectTokens(node, t);
  else if (type === "heredoc_redirect") {
    for (const c of childNodes(node)) {
      if (c.type === "heredoc_start") {
        const open = t.out.at(-1);
        if (open) open.text += c.text;
      } else if (!c.isNamed) t.out.push(operator(c, c.text, "redirect"));
      else if (c.type === "file_redirect" || (t.statements && STATEMENTS.has(c.type))) tokens(c, t);
    }
  } else if (type === "command") {
    const own: Tokens = { out: [], statements: t.statements };
    for (const c of childNodes(node)) tokens(c, own, c.type === "command_name" ? "name" : "arg");
    t.out.push(...joinTouching(own.out));
  } else if (type === "command_name") {
    for (const c of childNodes(node)) tokens(c, t, "name");
  } else if (
    type === "declaration_command" ||
    type === "unset_command" ||
    type === "test_command" ||
    type === "negated_command"
  ) {
    childNodes(node).forEach((c, i) => tokens(c, t, i === 0 ? "name" : "arg"));
  } else for (const c of childNodes(node)) tokens(c, t, role);
}

const wordsOf = (node: Node, statements = true): ShellWord[] => {
  const t: Tokens = { out: [], statements };
  tokens(node, t);
  return t.out;
};

type Builder = { source: string; parse: ShellParse };

function pushUnit(
  b: Builder,
  kind: ShellUnit["kind"],
  start: number,
  end: number,
  connector: ShellConnector | null,
  words: ShellWord[],
  literal?: string
): void {
  const { units } = b.parse;
  const previous = units.at(-1);
  const joined = connector === "|" || connector === "|&";
  const pipeline = previous && joined ? previous.pipeline : (previous?.pipeline ?? -1) + 1;
  const text = literal ?? b.source.slice(start, end).trim();
  if (text)
    units.push({ text, start, end, connector: previous ? connector : null, pipeline, kind, words });
}

/** Statements of a container in order, each tagged with the connector before it. */
function sequence(node: Node, b: Builder, connector: ShellConnector | null, from = 0): void {
  let pending = connector;
  for (const c of childNodes(node)) {
    if (c.startIndex < from) continue;
    if (!c.isNamed) {
      if (CONNECTOR_TOKENS.has(c.type))
        pending = c.type === ";;" ? ";" : (c.type as ShellConnector);
      continue;
    }
    if (c.type === "comment") continue;
    if (node.type !== "program" && !STATEMENTS.has(c.type) && WORD_NODES.has(c.type)) continue;
    visit(c, b, pending ?? "\n");
    pending = null;
  }
}

function bodyLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function redirectedUnit(node: Node, b: Builder, connector: ShellConnector | null): void {
  const body = node.childForFieldName("body");
  const redirects = childNodes(node).filter((c) => REDIRECTS.has(c.type));
  if (!body || body.type !== "command") {
    if (body) visit(body, b, connector);
    const files = redirects.filter((c) => c.type !== "heredoc_redirect");
    const last = b.parse.units.at(-1);
    if (
      files.length &&
      last?.kind === "command" &&
      (body?.type === "list" || body?.type === "pipeline")
    ) {
      // The grammar hangs `a && b 2>&1` on the whole list; the shell applies it to `b`.
      last.end = files.at(-1)!.endIndex;
      last.text = `${last.text} ${b.source.slice(files[0]!.startIndex, last.end)}`;
      last.words.push(...files.flatMap((c) => wordsOf(c)));
    } else if (files.length) {
      const words = files.flatMap((c) => wordsOf(c));
      pushUnit(b, "redirect", files[0]!.startIndex, files.at(-1)!.endIndex, "\n", words);
    }
  } else {
    let end = body.endIndex;
    for (const r of redirects) {
      const heads =
        r.type === "heredoc_redirect"
          ? childNodes(r).filter((c) => c.type === "heredoc_start" || c.type === "file_redirect")
          : [r];
      for (const h of heads) end = Math.max(end, h.endIndex);
    }
    pushUnit(b, "command", node.startIndex, end, connector, wordsOf(node, false));
  }
  for (const r of redirects) {
    if (r.type !== "heredoc_redirect") continue;
    childNodes(r)
      .filter((c) => STATEMENTS.has(c.type))
      .forEach((c) => visit(c, b, c.type === "pipeline" ? "|" : "\n"));
    const text = childNodes(r).find((c) => c.type === "heredoc_body")?.text ?? "";
    for (const line of bodyLines(text)) {
      pushUnit(b, "heredoc-line", r.startIndex, r.startIndex, "\n", [], line);
    }
  }
}

function visit(node: Node, b: Builder, connector: ShellConnector | null): void {
  const type = node.type;
  if (type === "comment") return;
  if (type === "redirected_statement") return redirectedUnit(node, b, connector);
  if (type === "list" || type === "pipeline" || type === "program")
    return sequence(node, b, connector);
  if (COMPOUND.has(type)) {
    const first = childNodes(node).find((c) => c.isNamed && STATEMENTS.has(c.type));
    const end = first ? first.startIndex : node.endIndex;
    const headEnd = trimTrailing(b.source.slice(node.startIndex, end), ";", true).length;
    const head = childNodes(node).filter((c) => c.endIndex <= end);
    pushUnit(
      b,
      "header",
      node.startIndex,
      node.startIndex + headEnd,
      connector,
      head.flatMap((c) => wordsOf(c))
    );
    return sequence(node, b, null, end);
  }
  if (
    type === "subshell" ||
    type === "compound_statement" ||
    type === "do_group" ||
    type === "else_clause" ||
    type === "elif_clause" ||
    type === "case_item"
  ) {
    return sequence(node, b, connector);
  }
  pushUnit(b, "command", node.startIndex, node.endIndex, connector, wordsOf(node));
}

function innerOf(node: Node): string {
  const first = childNodes(node)[0];
  const last = childNodes(node).at(-1);
  if (!first || !last || first === last) return "";
  return node.text
    .slice(first.endIndex - node.startIndex, last.startIndex - node.startIndex)
    .trim();
}

function scan(node: Node, parse: ShellParse, depth: number): void {
  let inner = depth;
  switch (node.type) {
    case "command_substitution":
    case "process_substitution":
      if (depth === 0) {
        const kind = node.type === "command_substitution" ? "command" : "process";
        parse.nests.push({ kind, body: innerOf(node) });
      }
      inner += 1;
      break;
    case "arithmetic_expansion":
      if (depth === 0) parse.nests.push({ kind: "arithmetic", body: "" });
      break;
    case "subshell":
    case "compound_statement":
      if (depth === 0) {
        const kind = node.type === "subshell" ? "subshell" : "group";
        parse.nests.push({ kind, body: innerOf(node) });
      }
      break;
    case "test_command": {
      // `[x]` and `[ x]` are plain words to the shell; only `[ x ]` is a test.
      const kids = childNodes(node);
      const spaced = kids.every((c, i) => i === 0 || c.startIndex > kids[i - 1]!.endIndex);
      if (!spaced) parse.ok = false;
      break;
    }
    case "file_redirect": {
      const [op, target] = wordsOf(node);
      if (op)
        parse.redirects.push({
          operator: op.text,
          target: target?.role === "target" ? target.text : undefined
        });
      break;
    }
    case "heredoc_redirect": {
      const body = childNodes(node).find((c) => c.type === "heredoc_body");
      const end = childNodes(node).find((c) => c.type === "heredoc_end");
      if (body && end) {
        const from = parse.source.lastIndexOf("\n", body.startIndex - 1) + 1;
        const host = node.parent?.childForFieldName("body");
        const piped = childNodes(node).flatMap((c) => c.descendantsOfType("command"));
        const hosts = [host, ...piped].flatMap((c) => (c?.type === "command" ? [c.text] : []));
        parse.heredocs.push({ from, to: end.startIndex, body: body.text, hosts });
      }
      break;
    }
  }
  for (const c of childNodes(node)) scan(c, parse, inner);
}

/** `\<newline>` between two word characters joins them in the shell; the grammar reads two words. */
const JOINED_CONTINUATION = /(?<=[^\s\\])\\\n(?=\S)/g;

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
    if (!flattened && new RegExp(JOINED_CONTINUATION).test(source)) {
      const literal = root
        .descendantsOfType(["raw_string", "ansi_c_string", "heredoc_body"])
        .map((n) => [n!.startIndex, n!.endIndex] as const);
      const joined = source.replace(JOINED_CONTINUATION, (match, at: number) =>
        literal.some(([from, to]) => at >= from && at < to) ? match : ""
      );
      return build(joined, true);
    }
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
