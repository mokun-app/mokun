/**
 * The Rust half of the product-source size ratchets: a brace scanner, not a
 * parser, that finds the `fn` items of a source file and their line counts.
 * Comments and literals are blanked first so their braces never count, and
 * test items (`#[cfg(test)]`, `#[test]`) are left out like test files.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export const RUST_ROOT = "apps/tauri-gui/src-tauri/src";

export const isRustProductFile = (name) => name.endsWith(".rs") && !name.endsWith("_test.rs");

const RAW_STRING_OPEN = /(?:br|cr|r)(#*)"/y;

function skipBlockComment(text, start) {
  let depth = 1;
  let i = start + 2;
  while (i < text.length && depth > 0) {
    if (text.startsWith("/*", i)) {
      depth += 1;
      i += 2;
    } else if (text.startsWith("*/", i)) {
      depth -= 1;
      i += 2;
    } else {
      i += 1;
    }
  }
  return i;
}

function skipQuoted(text, start, quote) {
  let i = start + 1;
  while (i < text.length && text[i] !== quote) i += text[i] === "\\" ? 2 : 1;
  return i + 1;
}

/** End of the raw string opening at `start`, or undefined when none opens there. */
function skipRawString(text, start) {
  if (/[A-Za-z0-9_]/.test(text[start - 1] ?? "")) return undefined;
  RAW_STRING_OPEN.lastIndex = start;
  const open = RAW_STRING_OPEN.exec(text);
  if (!open) return undefined;
  const close = `"${open[1]}`;
  const at = text.indexOf(close, RAW_STRING_OPEN.lastIndex);
  return at < 0 ? text.length : at + close.length;
}

/** End of the char literal at `start`, or undefined when the quote opens a lifetime or label. */
function skipCharLiteral(text, start) {
  if (text[start + 1] === "\\") return skipQuoted(text, start, "'");
  const point = text.codePointAt(start + 1);
  if (point === undefined) return undefined;
  const after = start + 1 + String.fromCodePoint(point).length;
  return text[after] === "'" ? after + 1 : undefined;
}

/** End of the comment or literal that starts at `i`, or undefined for plain code. */
function opaqueEnd(text, i) {
  const c = text[i];
  if (c === "/" && text[i + 1] === "/") {
    const newline = text.indexOf("\n", i);
    return newline < 0 ? text.length : newline;
  }
  if (c === "/" && text[i + 1] === "*") return skipBlockComment(text, i);
  if (c === '"') return skipQuoted(text, i, '"');
  if (c === "'") return skipCharLiteral(text, i);
  if (c === "r" || c === "b" || c === "c") return skipRawString(text, i);
  return undefined;
}

/** The source with comments and literals blanked; offsets and line breaks stay. */
export function maskRustSource(text) {
  let out = "";
  let copied = 0;
  let i = 0;
  while (i < text.length) {
    const end = opaqueEnd(text, i);
    if (end === undefined) {
      i += 1;
      continue;
    }
    out += text.slice(copied, i) + text.slice(i, end).replace(/[^\n]/g, " ");
    copied = end;
    i = end;
  }
  return out + text.slice(copied);
}

function tokenize(masked) {
  const tokens = [];
  let line = 1;
  for (const [value] of masked.matchAll(/\n|->|=>|::|r#\w+|\w+|[^\s\w]/g)) {
    if (value === "\n") line += 1;
    else tokens.push({ value, line });
  }
  return tokens;
}

const isName = (token) => token !== undefined && /^(?:r#)?[A-Za-z_]\w*$/.test(token.value);

/** Index after the `[...]` that opens at `open`, and whether it marks a test item. */
function readAttribute(tokens, open) {
  let depth = 0;
  let i = open;
  let body = "";
  for (; i < tokens.length; i += 1) {
    const { value } = tokens[i];
    if (value === "[") depth += 1;
    else if (value === "]") depth -= 1;
    body += value;
    if (depth === 0) break;
  }
  const inner = body.slice(1, -1);
  const test = /^(?:\w+::)*test(?:\(|$)|^cfg\((?:all\()?test[),]/.test(inner);
  return { next: i + 1, test };
}

/** The implemented type of an `impl` header: after `for` if present, generics dropped. */
function implLabel(tokens, start) {
  let angle = 0;
  let label = "impl";
  let named = false;
  for (let i = start + 1; i < tokens.length; i += 1) {
    const { value } = tokens[i];
    if (value === "<") angle += 1;
    else if (value === ">") angle -= 1;
    else if (angle > 0) continue;
    else if (value === "{" || value === "where" || value === ";") break;
    else if (value === "for") named = false;
    else if (isName(tokens[i]) && !["dyn", "mut"].includes(value)) {
      if (!named || tokens[i - 1].value === "::") label = value;
      named = true;
    }
  }
  return label;
}

/** The named item (`fn`, `mod`, `trait`, `impl`) that starts at `i`, if one does. */
function itemAt(tokens, i) {
  const { value, line } = tokens[i];
  if (value === "impl") return { kind: "impl", name: implLabel(tokens, i), line };
  if ((value === "fn" || value === "mod" || value === "trait") && isName(tokens[i + 1])) {
    return { kind: value, name: tokens[i + 1].value, line };
  }
  return undefined;
}

function scopeKey(scopes, item, used) {
  const parent = scopes.findLast((scope) => scope.key !== undefined);
  const separator = parent?.kind === "fn" ? ">" : ".";
  const own = parent ? `${parent.key}${separator}${item.name}` : item.name;
  if (item.kind !== "fn") return own;
  const seen = (used.get(own) ?? 0) + 1;
  used.set(own, seen);
  return seen > 1 ? `${own}#${seen}` : own;
}

/**
 * `fn` items with a body, `fn` line to closing brace, at least `minLength` lines.
 * Keys are `module.Type.method>nested` paths; a repeated key gets `#2`, `#3`…
 */
export function measureRustFunctions(text, minLength = 1) {
  const tokens = tokenize(maskRustSource(text));
  const found = [];
  const scopes = [];
  const used = new Map();
  let pending;
  let testAttribute = false;
  let nesting = 0;
  for (let i = 0; i < tokens.length; i += 1) {
    const { value, line } = tokens[i];
    if (value === "#" && tokens[i + 1]?.value === "[") {
      const attribute = readAttribute(tokens, i + 1);
      testAttribute ||= attribute.test;
      i = attribute.next - 1;
    } else if (value === "(" || value === "[") nesting += 1;
    else if (value === ")" || value === "]") nesting -= 1;
    else if (value === "{") {
      const test = testAttribute || Boolean(pending?.test) || Boolean(scopes.at(-1)?.test);
      const key = pending ? scopeKey(scopes, pending, used) : undefined;
      scopes.push({ ...pending, key, test });
      pending = undefined;
      testAttribute = false;
    } else if (value === "}") {
      const scope = scopes.pop();
      if (scope?.kind !== "fn" || scope.test) continue;
      const length = line - scope.line + 1;
      if (length >= minLength) found.push({ key: scope.key, length });
    } else if (value === ";" && nesting === 0) {
      pending = undefined;
      testAttribute = false;
    } else if (!pending) {
      const item = itemAt(tokens, i);
      if (item) {
        pending = { ...item, test: testAttribute };
        testAttribute = false;
      }
    }
  }
  return found;
}

function walkRust(dir, out) {
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) {
      if (name !== "tests") walkRust(abs, out);
    } else if (isRustProductFile(name)) {
      out.push(abs);
    }
  }
}

/** `<repo-relative path>#<key>` → line count of every Rust product function over the threshold. */
export function rustFunctionLengths(root, minLength) {
  const lengths = {};
  const source = path.join(root, RUST_ROOT);
  if (!existsSync(source)) return lengths;
  const files = [];
  walkRust(source, files);
  for (const abs of files.sort()) {
    const file = path.relative(root, abs).split(path.sep).join("/");
    for (const { key, length } of measureRustFunctions(readFileSync(abs, "utf8"), minLength)) {
      lengths[`${file}#${key}`] = length;
    }
  }
  return lengths;
}
