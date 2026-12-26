/**
 * Flattening a node of the bash tree into its words, each dequoted and tagged
 * with its role.
 */
import type { Node } from "web-tree-sitter";
import { dequote, isGlobOrBrace, childNodes, WORD_NODES } from "./shell-dequote.js";
import type { ShellWord, ShellRole } from "./shell-parse.js";

export const STATEMENTS = new Set(
  "command pipeline list redirected_statement subshell compound_statement negated_command test_command declaration_command unset_command variable_assignment variable_assignments for_statement c_style_for_statement while_statement if_statement case_statement case_item function_definition do_group else_clause elif_clause".split(
    " "
  )
);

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

export const wordsOf = (node: Node, statements = true): ShellWord[] => {
  const t: Tokens = { out: [], statements };
  tokens(node, t);
  return t.out;
};
