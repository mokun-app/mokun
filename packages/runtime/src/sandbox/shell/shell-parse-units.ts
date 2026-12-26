/**
 * Walking the bash tree into execution units with their connectors, and into
 * the nests, redirects and here-documents found at any depth.
 */
import type { Node } from "web-tree-sitter";
import { childNodes, WORD_NODES } from "./shell-dequote.js";
import { trimTrailing } from "../../utils/char-trim.js";
import type { ShellParse, ShellUnit, ShellConnector, ShellWord } from "./shell-parse.js";
import { STATEMENTS, wordsOf } from "./shell-parse-words.js";

/** Statement containers whose text before the first statement is a header (`for x in a`). */
const COMPOUND = new Set(
  "for_statement c_style_for_statement while_statement if_statement case_statement function_definition".split(
    " "
  )
);
const CONNECTOR_TOKENS = new Set([";", "&", ";;", "|", "|&", "&&", "||"]);
const REDIRECTS = new Set("file_redirect herestring_redirect heredoc_redirect".split(" "));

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

export function visit(node: Node, b: Builder, connector: ShellConnector | null): void {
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

export function scan(node: Node, parse: ShellParse, depth: number): void {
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
