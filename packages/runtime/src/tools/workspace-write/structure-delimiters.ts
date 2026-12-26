/** Delimiter and tag balance for markup, stylesheets and bracket-delimited source. */

import { removeSpans } from "../../utils/text-utils.js";
import {
  CODE_BALANCE_RE,
  JSON_RE,
  MARKUP_RE,
  STYLE_RE,
  TS_JS_RE,
  hasDashComments,
  hasHashComments
} from "./structure-file-kinds.js";

interface OpenDelimiter {
  char: string;
  expected: string;
  line: number;
  column: number;
}

interface OpenString {
  quote: "'" | '"' | "`";
  triple: boolean;
  line: number;
  column: number;
}

/** What opens at a character; `skip` counts the further characters of the opening. */
type TokenOpening =
  | { kind: "lineComment"; skip: number }
  | { kind: "blockComment"; skip: number }
  | { kind: "string"; quote: OpenString["quote"]; triple: boolean; skip: number };

function openingToken(
  syntax: { relativePath: string; hashComments: boolean; dashComments: boolean },
  char: string,
  next: string,
  next2: string
): TokenOpening | null {
  if (char === "/" && next === "/") return { kind: "lineComment", skip: 1 };
  if (char === "/" && next === "*") return { kind: "blockComment", skip: 1 };
  if (syntax.hashComments && char === "#") return { kind: "lineComment", skip: 0 };
  if (syntax.dashComments && char === "-" && next === "-") return { kind: "lineComment", skip: 1 };
  if (char === "'" || char === '"' || char === "`") {
    const triple =
      (syntax.relativePath.endsWith(".py") || syntax.relativePath.endsWith(".pyw")) &&
      char !== "`" &&
      next === char &&
      next2 === char;
    return { kind: "string", quote: char, triple, skip: triple ? 2 : 0 };
  }
  return null;
}

/** One character inside an open string: whether it closes there, and how many more belong to it. */
function stringStep(
  open: OpenString,
  char: string,
  next: string,
  next2: string
): { closed: boolean; skip: number } {
  if (open.triple) {
    const closed = char === open.quote && next === open.quote && next2 === open.quote;
    return { closed, skip: closed ? 2 : 0 };
  }
  if (char === "\\") return { closed: false, skip: 1 };
  return { closed: char === open.quote, skip: 0 };
}

function matchBracket(
  stack: OpenDelimiter[],
  errors: string[],
  char: string,
  line: number,
  column: number
): void {
  if (char === "(" || char === "[" || char === "{") {
    stack.push({ char, expected: closingDelimiter(char), line, column });
    return;
  }
  if (char === ")" || char === "]" || char === "}") {
    const last = stack.pop();
    if (!last) {
      errors.push(`Line ${line}, column ${column}: unexpected closing "${char}".`);
      return;
    }
    if (last.expected !== char) {
      errors.push(
        `Line ${line}, column ${column}: expected "${last.expected}" to close "${last.char}" from line ${last.line}, found "${char}".`
      );
    }
  }
}

function findDelimitedTextErrors(relativePath: string, content: string): string[] {
  const errors: string[] = [];
  const stack: OpenDelimiter[] = [];
  const syntax = {
    relativePath,
    hashComments: hasHashComments(relativePath),
    dashComments: hasDashComments(relativePath)
  };
  let line = 1;
  let column = 0;
  let lineComment = false;
  let blockComment: { line: number; column: number } | undefined;
  let string: OpenString | undefined;

  for (let index = 0; index < content.length; index++) {
    const char = content[index] ?? "";
    const next = content[index + 1] ?? "";
    const next2 = content[index + 2] ?? "";

    if (char === "\n") {
      line += 1;
      column = 0;
      lineComment = false;
      continue;
    }
    column += 1;

    if (lineComment) continue;

    if (blockComment) {
      if (char === "*" && next === "/") {
        blockComment = undefined;
        index += 1;
        column += 1;
      }
      continue;
    }

    if (string) {
      const step = stringStep(string, char, next, next2);
      if (step.closed) string = undefined;
      index += step.skip;
      column += step.skip;
      continue;
    }

    const opening = openingToken(syntax, char, next, next2);
    if (!opening) {
      matchBracket(stack, errors, char, line, column);
      continue;
    }
    if (opening.kind === "lineComment") lineComment = true;
    else if (opening.kind === "blockComment") blockComment = { line, column };
    else string = { quote: opening.quote, triple: opening.triple, line, column };
    index += opening.skip;
    column += opening.skip;
  }

  if (blockComment) {
    errors.push(`Unclosed block comment starting at line ${blockComment.line}.`);
  }
  if (string) {
    errors.push(`Unclosed string literal starting at line ${string.line}.`);
  }
  for (const item of stack.slice(-3).reverse()) {
    errors.push(`Unclosed "${item.char}" opened at line ${item.line}, column ${item.column}.`);
  }
  return errors;
}

function closingDelimiter(char: string): string {
  if (char === "(") return ")";
  if (char === "[") return "]";
  return "}";
}

/** HTML elements whose end tag may be left out: a parent's end tag (or the file's end) closes them. */
const HTML_OPTIONAL_END_TAGS = new Set([
  "html",
  "head",
  "body",
  "li",
  "dt",
  "dd",
  "p",
  "rt",
  "rp",
  "optgroup",
  "option",
  "colgroup",
  "caption",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th"
]);

const HTML_RE = /\.html?$/i;

function findMarkupBalanceErrors(content: string, html: boolean): string[] {
  const optionalEnd = (tag: string) => html && HTML_OPTIONAL_END_TAGS.has(tag);
  const errors: string[] = [];
  // Removed spans keep their line breaks so every reported line is a line of the file.
  const keepLines = (span: string) => span.replace(/[^\n]/g, "");
  const sanitized = (
    [
      [/<!--/g, /--!?>/g],
      [/<!\[CDATA\[/g, /\]\]>/g],
      [/<script\b/gi, /<\/script\s*>/gi],
      [/<style\b/gi, /<\/style\s*>/gi],
      [/<textarea\b/gi, /<\/textarea\s*>/gi]
    ] as const
  ).reduce((text, [open, close]) => removeSpans(text, open, close, keepLines), content);
  const voidTags = new Set([
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr"
  ]);
  const stack: Array<{ tag: string; line: number }> = [];
  // The space after `<` and after `/` sit in separate groups so no run of
  // white space can be split between two quantifiers.
  const tagRe = /<\s*(?:(\/)\s*)?([A-Za-z][\w:-]*)(?:\s[^<>]*)?>/g;
  const lineAt = lineCounter(sanitized);
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(sanitized)) !== null) {
    const full = match[0] ?? "";
    const closing = Boolean(match[1]);
    const tag = (match[2] ?? "").toLowerCase();
    if (!tag || full.startsWith("<!") || full.startsWith("<?")) continue;
    if (!closing && (voidTags.has(tag) || /\/\s*>$/.test(full))) continue;

    const line = lineAt(match.index);
    if (!closing) {
      stack.push({ tag, line });
      continue;
    }

    const open = stack.findLastIndex((item) => item.tag === tag);
    // A closing tag nothing opened is dropped, as an HTML parser drops it, so it
    // reports once instead of also closing the elements around it.
    if (open < 0) {
      errors.push(`Line ${line}: unexpected closing </${tag}> tag.`);
      continue;
    }
    if (stack.slice(open + 1).every((item) => optionalEnd(item.tag))) {
      stack.length = open;
      continue;
    }
    while (optionalEnd(stack[stack.length - 1]!.tag)) stack.pop();
    const last = stack.pop()!;
    errors.push(
      `Line ${line}: closing </${tag}> does not match <${last.tag}> opened at line ${last.line}.`
    );
  }

  const unclosed = stack.filter((item) => !optionalEnd(item.tag));
  for (const item of unclosed.slice(-3).reverse()) {
    errors.push(`Unclosed <${item.tag}> tag opened at line ${item.line}.`);
  }
  return errors;
}

/**
 * Line number of each offset in `content`, asked in ascending order: every line
 * break is counted once, where counting from the start per tag is quadratic.
 */
function lineCounter(content: string): (index: number) => number {
  let at = 0;
  let line = 1;
  return (index) => {
    for (; at < index; at++) if (content[at] === "\n") line += 1;
    return line;
  };
}

export function findBalanceErrors(relativePath: string, content: string): string[] {
  if (JSON_RE.test(relativePath) || TS_JS_RE.test(relativePath)) return [];
  if (MARKUP_RE.test(relativePath)) {
    return findMarkupBalanceErrors(content, HTML_RE.test(relativePath));
  }
  if (STYLE_RE.test(relativePath) || CODE_BALANCE_RE.test(relativePath)) {
    return findDelimitedTextErrors(relativePath, content);
  }
  return [];
}
