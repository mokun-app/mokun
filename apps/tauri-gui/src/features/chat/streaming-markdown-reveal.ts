/**
 * Streaming answer reveal plane — mirrors `StreamingMarkdownReveal.swift`.
 * Hides half-finished trailing tables / mermaid·html fences / math / images
 * until complete, then paces character reveal with a backlog-scaled curve.
 */

import { scanFences } from "../../ui/markdown/markdown-parser.js";

export const SNAP_REVEAL_THRESHOLD = 2_000;

/** @provenance derived - the slowest pace of `smoothRevealStep` (empty backlog) */
export const MIN_REVEAL_CHARS_PER_SECOND = 110;

export function smoothRevealStep(remaining: number, elapsed = 1 / 60): number {
  const charactersPerSecond = Math.min(
    900,
    MIN_REVEAL_CHARS_PER_SECOND + Math.sqrt(Math.max(0, remaining)) * 10
  );
  const frameBudget = Math.ceil(charactersPerSecond * elapsed);
  return Math.max(1, frameBudget);
}

export function nextVisibleText(current: string, target: string, elapsed = 1 / 60): string {
  if (current.length >= target.length) return target;
  const remaining = target.length - current.length;
  const step = smoothRevealStep(remaining, elapsed);
  return target.slice(0, Math.min(target.length, current.length + step));
}

export function commonPrefix(left: string, right: string): string {
  const limit = Math.min(left.length, right.length);
  let i = 0;
  while (i < limit && left[i] === right[i]) i += 1;
  return left.slice(0, i);
}

function isMarkdownTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 2;
}

function isMarkdownTableSeparatorRow(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return false;
  const inner = trimmed.slice(1, -1).replace(/\|/g, "");
  return inner.length > 0 && /^[\s:-]+$/.test(inner);
}

function isMarkdownTableBlock(lines: string[]): boolean {
  if (lines.length < 2) return false;
  if (!isMarkdownTableRow(lines[0]!) || !isMarkdownTableSeparatorRow(lines[1]!)) return false;
  return lines.every((line) => isMarkdownTableRow(line) || isMarkdownTableSeparatorRow(line));
}

function activeTrailingTableRange(text: string): { start: number; end: number } | null {
  if (!text) return null;
  const lines = text.split("\n");
  let last = lines.length - 1;
  while (last >= 0 && lines[last]!.trim().length === 0) last -= 1;
  if (last < 0) return null;
  if (!isMarkdownTableRow(lines[last]!) && !isMarkdownTableSeparatorRow(lines[last]!)) return null;

  let first = last;
  while (first > 0) {
    const previous = lines[first - 1]!;
    if (isMarkdownTableRow(previous) || isMarkdownTableSeparatorRow(previous)) first -= 1;
    else break;
  }
  const tableLines = lines.slice(first, last + 1);
  if (!isMarkdownTableBlock(tableLines)) return null;

  const prefix = lines.slice(0, first).join("\n");
  const start = prefix.length === 0 ? 0 : prefix.length + 1;
  return { start, end: text.length };
}

function hideActiveTrailingTable(text: string): string {
  const range = activeTrailingTableRange(text);
  if (!range) return text;
  return text.slice(0, range.start).trimEnd();
}

/** Info strings of the fences that paint only once closed. */
const DEFERRED_FENCE_INFO = /^\s*(?:mermaid|html|htm)/i;

function activeTrailingDeferredFence(text: string): { start: number; end: number } | null {
  const lines = text.split("\n");
  const { open } = scanFences(lines);
  if (!open || !DEFERRED_FENCE_INFO.test(open.info)) return null;
  const before = lines.slice(0, open.line).join("\n");
  return { start: open.line === 0 ? 0 : before.length + 1, end: text.length };
}

function activeTrailingMathBlock(text: string): { start: number; end: number } | null {
  const opener = text.lastIndexOf("$$");
  if (opener < 0) return null;
  const before = text.slice(0, opener);
  const delimiterCount = before.split("$$").length - 1;
  if (delimiterCount % 2 !== 0) return null;
  return { start: opener, end: text.length };
}

function activeTrailingImageMarkdown(text: string): { start: number; end: number } | null {
  const lineStart = text.lastIndexOf("\n") + 1;
  const line = text.slice(lineStart);
  const opener = line.indexOf("![");
  if (opener < 0) return null;
  const afterAlt = line.slice(opener + 2);
  const closeAlt = afterAlt.indexOf("](");
  if (closeAlt < 0) return null;
  if (afterAlt.slice(closeAlt + 2).includes(")")) return null;
  return { start: lineStart + opener, end: text.length };
}

/**
 * `text` as painted while it is revealed: a link at its end whose address is
 * still arriving shows as its label, so no raw address runs through the prose.
 */
export function withUnfinishedLinkAsLabel(text: string): string {
  const lineStart = text.lastIndexOf("\n") + 1;
  const address = text.lastIndexOf("](");
  if (address < lineStart || text.includes(")", address)) return text;
  const opener = text.lastIndexOf("[", address);
  if (opener < lineStart || scanFences(text.split("\n")).open) return text;
  if (text[opener - 1] === "!") return text.slice(0, opener - 1);
  return text.slice(0, opener) + text.slice(opener + 1, address);
}

function hideActiveTrailingDeferredBlock(text: string): string {
  if (!text) return text;
  const fence = activeTrailingDeferredFence(text);
  if (fence) return text.slice(0, fence.start).trimEnd();
  const math = activeTrailingMathBlock(text);
  if (math) return text.slice(0, math.start).trimEnd();
  const image = activeTrailingImageMarkdown(text);
  if (image) return text.slice(0, image.start).trimEnd();
  return text;
}

/** Text safe to render while the live stream is still growing. */
export function visibleTarget(text: string, hideActiveTrailingTables = true): string {
  const tableSafe = hideActiveTrailingTables ? hideActiveTrailingTable(text) : text;
  return hideActiveTrailingDeferredBlock(tableSafe);
}

function matchesAt(chars: string, index: number, literal: string): boolean {
  if (index + literal.length > chars.length) return false;
  return chars.slice(index, index + literal.length).toLowerCase() === literal.toLowerCase();
}

function deferredFenceEnd(chars: string, start: number): number | null {
  if (chars[start] !== "`" && chars[start] !== "~") return null;
  const lines = chars.slice(start).split("\n");
  const head = scanFences(lines.slice(0, 1)).open;
  if (!head || !DEFERRED_FENCE_INFO.test(head.info)) return null;
  const { firstClose } = scanFences(lines);
  if (firstClose === null) return null;
  return start + lines.slice(0, firstClose + 1).join("\n").length;
}

function mathBlockEnd(chars: string, start: number): number | null {
  if (!matchesAt(chars, start, "$$")) return null;
  let index = start + 2;
  while (index + 1 < chars.length) {
    if (chars[index] === "$" && chars[index + 1] === "$") return index + 2;
    index += 1;
  }
  return null;
}

function tableEnd(chars: string, start: number): number | null {
  if (chars[start] !== "|") return null;
  if (start > 0 && chars[start - 1] !== "\n") return null;

  const lines: Array<{ start: number; end: number }> = [];
  let lineStart = start;
  let index = start;
  while (index <= chars.length) {
    if (index === chars.length || chars[index] === "\n") {
      lines.push({ start: lineStart, end: index });
      lineStart = index + 1;
      const line = chars.slice(lines[lines.length - 1]!.start, lines[lines.length - 1]!.end);
      const trimmed = line.trim();
      if (!(trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 2)) {
        lines.pop();
        break;
      }
    }
    index += 1;
  }
  if (lines.length < 2) return null;
  const separator = chars.slice(lines[1]!.start, lines[1]!.end).trim();
  const inner = separator.replace(/^\|/, "").replace(/\|$/, "");
  if (
    !separator.startsWith("|") ||
    !separator.endsWith("|") ||
    inner.length === 0 ||
    !/^[\s|:-]+$/.test(inner)
  ) {
    return null;
  }
  return lines[lines.length - 1]!.end;
}

function imageMarkdownEnd(chars: string, start: number): number | null {
  if (start + 1 >= chars.length || chars[start] !== "!" || chars[start + 1] !== "[") return null;
  let index = start + 2;
  while (index < chars.length && chars[index] !== "]") {
    if (chars[index] === "\n") return null;
    index += 1;
  }
  if (index + 1 >= chars.length || chars[index] !== "]" || chars[index + 1] !== "(") return null;
  index += 2;
  while (index < chars.length && chars[index] !== ")") {
    if (chars[index] === "\n") return null;
    index += 1;
  }
  if (index >= chars.length || chars[index] !== ")") return null;
  return index + 1;
}

/**
 * When the reveal cursor sits at the start of a structure that must not paint
 * half-finished, return the offset just past its end so one frame reveals it.
 */
export function atomicBlockEnd(text: string, offset: number): number | null {
  if (offset >= text.length) return null;
  let start = offset;
  while (start < text.length && /\s/u.test(text[start]!)) start += 1;
  if (start >= text.length) return null;
  return (
    deferredFenceEnd(text, start) ??
    mathBlockEnd(text, start) ??
    tableEnd(text, start) ??
    imageMarkdownEnd(text, start)
  );
}
