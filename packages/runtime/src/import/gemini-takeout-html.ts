/**
 * Google Takeout › My Activity › Gemini Apps, HTML (Takeout's default): one
 * `outer-cell` per turn, newest first. The body cell holds, split by top-level
 * `<br>`: the prompt behind its localized verb, optional note lines (attached
 * files), the time stamp, then the answer as HTML. Cells name their chat only
 * through `gemini.google.com/app/<id>` links, which is also the signature.
 */
import { decodeEntities, parseHtmlTree } from "../utils/html-to-markdown.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { numericCore } from "../utils/text-utils.js";
import { isDateTime, normalizeStamp, resolveStampTimes } from "./gemini-activity-time.js";
import { chatIdOfUrl, type Turn } from "./gemini-link.js";

/** Head of the file scanned for cells and chat links when sniffing. @provenance cap */
const SNIFF_CHARS = 4 * 1024 * 1024;
/** Longest segment still taken for a time stamp, in UTF-16 units. @provenance cap */
const STAMP_MAX_UNITS = 80;

const CELL_START = String.raw`<div\b[^>]*\bclass="[^"]*\bouter-cell\b`;
const HREF = /\bhref="([^"]+)"/g;
const NAME_LINE = /^[\p{Pd}•·*]\s*\S/u;

interface Node {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  outerHTML?: string;
  childNodes: ArrayLike<Node>;
  getAttribute?(name: string): string | null;
  querySelector(selector: string): Node | null;
  querySelectorAll(selector: string): ArrayLike<Node>;
}

const NO_BREAK_SPACES = new RegExp("[\\u00a0\\u202f]", "g");
/** DOM `nodeType` of an element. @provenance external */
const ELEMENT = 1;
/** DOM `nodeType` of a text node. @provenance external */
const TEXT = 3;

function classes(node: Node): string[] {
  return (node.getAttribute?.("class") ?? "").split(/\s+/);
}

/** Whether a file is Gemini activity: outer cells, and chat links among its first cells. */
export function looksLikeGeminiHtml(text: string): boolean {
  const head = text.slice(0, SNIFF_CHARS);
  const start = new RegExp(CELL_START).exec(head);
  if (!start) return false;
  for (const match of head.slice(start.index).matchAll(HREF)) {
    if (chatIdOfUrl(decodeEntities(match[1] as string))) return true;
  }
  return false;
}

/** The markup text of a node, the way it was written. */
function markupOf(node: Node): string {
  if (node.nodeType === ELEMENT) return node.outerHTML ?? "";
  if (node.nodeType !== TEXT) return "";
  return (node.textContent ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function textOf(nodes: readonly Node[]): string {
  return nodes
    .map((node) => node.textContent ?? "")
    .join("")
    .replace(NO_BREAK_SPACES, " ");
}

/** The nodes of the body cell cut at its top-level `<br>`s. */
function segmentsOf(cell: Node): Node[][] {
  const segments: Node[][] = [[]];
  for (const node of Array.from(cell.childNodes)) {
    if (node.nodeName === "BR") segments.push([]);
    else (segments.at(-1) as Node[]).push(node);
  }
  return segments;
}

function bodyCellOf(root: Node): Node | undefined {
  const cells = Array.from(root.querySelectorAll(".content-cell")).filter(
    (cell) => !classes(cell).includes("mdl-typography--text-right")
  );
  return cells.find((cell) => classes(cell).includes("mdl-typography--body-1")) ?? cells[0];
}

function isStamp(segment: readonly Node[]): boolean {
  const text = textOf(segment).trim();
  return text.length <= STAMP_MAX_UNITS && isDateTime(text);
}

/** Attached files: the largest of a counted note and the "- name" lines. */
function filesOf(notes: readonly string[]): number {
  const lines = notes.flatMap((note) => note.split("\n")).map((line) => line.trim());
  const named = lines.filter((line) => NAME_LINE.test(line)).length;
  let counted = 0;
  for (const line of lines.filter((l) => !NAME_LINE.test(l))) {
    for (const token of line.split(/\s+/)) {
      const core = numericCore(token);
      if (core && /^\d+$/.test(core.text)) counted = Math.max(counted, Number(core.text));
    }
  }
  return Math.max(counted, named);
}

interface Cell {
  stamp: string | undefined;
  turn: Omit<Turn, "time">;
}

function readCell(chunk: string): Cell | undefined {
  const document = parseHtmlTree(chunk) as Node;
  const root = document.querySelector(".outer-cell");
  const body = root && bodyCellOf(root);
  if (!root || !body) return undefined;
  const ids = [
    ...new Set(
      Array.from(root.querySelectorAll("a"))
        .map((link) => chatIdOfUrl(link.getAttribute?.("href")))
        .filter((id): id is string => id !== undefined)
    )
  ];
  const segments = segmentsOf(body);
  const stampAt = segments.findIndex((segment, i) => i > 0 && isStamp(segment));
  const kept = segments.slice(stampAt < 0 ? 1 : stampAt + 1);
  const html = kept.map((segment) => segment.map(markupOf).join("")).join("<br>");
  const shown = kept.flat().filter((node) => node.nodeType === ELEMENT || node.nodeType === TEXT);
  const blank = textOf(shown).trim() === "" && !/<img\b/i.test(html);
  const notes = stampAt < 0 ? [] : segments.slice(1, stampAt).map((s) => textOf(s));
  const previews = root.querySelectorAll(".image-preview").length;
  const pictures = root.querySelectorAll("img").length;
  return {
    stamp: stampAt < 0 ? undefined : normalizeStamp(textOf(segments[stampAt] as Node[])),
    turn: {
      title: textOf(segments[0] as Node[]).trim(),
      html: blank ? "" : html,
      files: filesOf(notes),
      images: Math.max(previews, pictures),
      ids
    }
  };
}

/** The turns of one Gemini activity HTML file, and how many cells could not be read. */
export function readGeminiHtml(text: string): { turns: Turn[]; skipped: number } {
  const starts = Array.from(text.matchAll(new RegExp(CELL_START, "g")), (m) => m.index);
  const cells: Cell[] = [];
  let skipped = 0;
  starts.forEach((start, i) => {
    try {
      const cell = readCell(text.slice(start, starts[i + 1] ?? text.length));
      if (cell && cell.turn.ids.length > 0 && cell.turn.title) cells.push(cell);
      else skipped++;
    } catch (error) {
      noteSuppressedError("gemini-takeout-html.readCell", error, "best-effort");
      skipped++;
    }
  });
  const times = resolveStampTimes(cells.map((cell) => cell.stamp));
  return { turns: cells.map((cell, i) => ({ ...cell.turn, time: times[i] as number })), skipped };
}
