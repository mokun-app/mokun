/** Shared reading of Swift client sources for the Swift inventory tests. */

import { readdirSync, statSync } from "node:fs";
import path from "node:path";

export function walkSwift(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) walkSwift(abs, out);
    else if (name.endsWith(".swift")) out.push(abs);
  }
  return out;
}

/**
 * Swift source with comments (block comments nest) and string literal contents
 * blanked, newlines kept. Code inside `\( … )` interpolation stays.
 */
export function swiftCode(source: string): string {
  const out: string[] = [];
  scanCode(source, 0, out, false);
  return out.join("");
}

const STRING_OPEN = /(#*)("""|")/y;

function scanCode(source: string, from: number, out: string[], interpolation: boolean): number {
  let depth = 0;
  let i = from;
  while (i < source.length) {
    if (source.startsWith("//", i)) {
      i = blank(source, i, lineEnd(source, i), out);
      continue;
    }
    if (source.startsWith("/*", i)) {
      i = blank(source, i, blockCommentEnd(source, i), out);
      continue;
    }
    STRING_OPEN.lastIndex = i;
    const open = STRING_OPEN.exec(source);
    if (open) {
      out.push(open[0]);
      i = scanString(source, i + open[0].length, open[1]!, open[2]!, out);
      continue;
    }
    const c = source[i]!;
    if (c === "(") depth++;
    if (c === ")" && depth-- === 0 && interpolation) return i;
    out.push(c);
    i++;
  }
  return i;
}

function scanString(
  source: string,
  from: number,
  hashes: string,
  quote: string,
  out: string[]
): number {
  const close = quote + hashes;
  const escape = `\\${hashes}`;
  let i = from;
  while (i < source.length) {
    if (source.startsWith(close, i)) {
      out.push(close);
      return i + close.length;
    }
    if (quote === '"' && source[i] === "\n") return i;
    if (source.startsWith(`${escape}(`, i)) {
      out.push(" ");
      i = scanCode(source, i + escape.length + 1, out, true) + 1;
      out.push(" ");
      continue;
    }
    const step = source.startsWith(escape, i) ? escape.length + 1 : 1;
    i = blank(source, i, i + step, out);
  }
  return i;
}

function blank(source: string, from: number, to: number, out: string[]): number {
  out.push(source.slice(from, to).replace(/[^\n]/g, " "));
  return to;
}

function lineEnd(source: string, from: number): number {
  const end = source.indexOf("\n", from);
  return end < 0 ? source.length : end;
}

function blockCommentEnd(source: string, from: number): number {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    if (source.startsWith("/*", i)) {
      depth++;
      i++;
    } else if (source.startsWith("*/", i)) {
      depth--;
      i++;
      if (depth === 0) return i + 1;
    }
  }
  return source.length;
}
