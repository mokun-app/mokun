/**
 * Rich text ↔ editable markup for in-place editing: a WhiteboardText (text +
 * mark ranges) becomes escaped HTML with <b>/<i>/<u>/<s>/<a> runs and <br>
 * line breaks; what the browser's editing leaves behind (its own tags, inline
 * styles, <div>/<p> lines, &nbsp;) reads back into text + merged ranges.
 * Links survive only as https.
 */

import type { WhiteboardText } from "../whiteboard/whiteboard-spec-types.js";

type Mark = NonNullable<WhiteboardText["marks"]>[number];
type MarkName = Mark["mark"];

const TAGS: Record<Exclude<MarkName, "link">, string> = {
  bold: "b",
  italic: "i",
  underline: "u",
  strike: "s"
};

function escape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Editable markup for a text (lists edit as plain lines; the list flag is kept by the caller). */
export function richToHtml(content: string | WhiteboardText): string {
  const text = typeof content === "string" ? content : content.text;
  const marks = typeof content === "string" ? [] : (content.marks ?? []);
  const cuts = [...new Set([0, text.length, ...marks.flatMap((mark) => [mark.start, mark.end])])]
    .filter((cut) => cut >= 0 && cut <= text.length)
    .sort((a, b) => a - b);
  let html = "";
  for (let index = 0; index < cuts.length - 1; index += 1) {
    const start = cuts[index]!;
    const end = cuts[index + 1]!;
    let run = escape(text.slice(start, end)).replace(/\n/g, "<br>");
    for (const mark of marks) {
      if (mark.start > start || mark.end < end) continue;
      run =
        mark.mark === "link"
          ? `<a href="${escape(mark.href ?? "")}">${run}</a>`
          : `<${TAGS[mark.mark]}>${run}</${TAGS[mark.mark]}>`;
    }
    html += run;
  }
  // A trailing line break needs a second <br> to show an empty last line.
  return text.endsWith("\n") ? `${html}<br>` : html;
}

interface Active {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  href: string | undefined;
}

function activeFor(node: Element, parent: Active): Active {
  const next = { ...parent };
  const tag = node.tagName;
  const style = (node as HTMLElement).style;
  if (
    tag === "B" ||
    tag === "STRONG" ||
    Number(style?.fontWeight) >= 600 ||
    style?.fontWeight === "bold"
  )
    next.bold = true;
  if (tag === "I" || tag === "EM" || style?.fontStyle === "italic") next.italic = true;
  const decoration = style?.textDecorationLine || style?.textDecoration || "";
  if (tag === "U" || decoration.includes("underline")) next.underline = true;
  if (tag === "S" || tag === "STRIKE" || tag === "DEL" || decoration.includes("line-through"))
    next.strike = true;
  if (tag === "A") {
    const href = node.getAttribute("href") ?? "";
    if (/^https:\/\//i.test(href.trim())) next.href = href.trim();
  }
  return next;
}

const BLOCKS = new Set(["DIV", "P", "LI", "H1", "H2", "H3", "BLOCKQUOTE"]);

/** Read edited markup back into text + mark ranges (adjacent equal runs merged). */
export function htmlToRich(root: Node): { text: string; marks: Mark[] } {
  let text = "";
  const runs: Array<{ start: number; end: number; active: Active }> = [];
  const walk = (node: Node, active: Active): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = (node.textContent ?? "").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
      if (!value) return;
      runs.push({ start: text.length, end: text.length + value.length, active });
      text += value;
      return;
    }
    if (!(node instanceof Element)) return;
    if (node.tagName === "BR") {
      text += "\n";
      return;
    }
    const block = BLOCKS.has(node.tagName) && node !== root;
    if (block && text.length > 0 && !text.endsWith("\n")) text += "\n";
    const inner = node === root ? active : activeFor(node, active);
    for (const child of Array.from(node.childNodes)) walk(child, inner);
    // A block that ends in <br> already broke its line.
    if (block && node.nextSibling && !text.endsWith("\n")) text += "\n";
  };
  walk(root, { bold: false, italic: false, underline: false, strike: false, href: undefined });
  // The last line break is only there to show the last line (a trailing <br>): drop one.
  if (text.endsWith("\n")) text = text.slice(0, -1);
  const marks: Mark[] = [];
  const lastOf = (match: (mark: Mark) => boolean): Mark | undefined => {
    for (let index = marks.length - 1; index >= 0; index -= 1)
      if (match(marks[index]!)) return marks[index];
    return undefined;
  };
  for (const name of ["bold", "italic", "underline", "strike"] as const) {
    for (const run of runs) {
      if (!run.active[name] || run.start >= text.length) continue;
      const last = lastOf((mark) => mark.mark === name);
      if (last && last.end === run.start) last.end = Math.min(run.end, text.length);
      else marks.push({ start: run.start, end: Math.min(run.end, text.length), mark: name });
    }
  }
  for (const run of runs) {
    const href = run.active.href;
    if (!href || run.start >= text.length) continue;
    const last = lastOf((mark) => mark.mark === "link" && mark.href === href);
    if (last && last.end === run.start) last.end = Math.min(run.end, text.length);
    else marks.push({ start: run.start, end: Math.min(run.end, text.length), mark: "link", href });
  }
  return { text, marks };
}

/** Same text and marks (order-insensitive)? */
export function sameRich(a: string | WhiteboardText, b: { text: string; marks: Mark[] }): boolean {
  const left =
    typeof a === "string"
      ? { text: a, marks: [] as Mark[] }
      : { text: a.text, marks: a.marks ?? [] };
  const key = (marks: Mark[]) =>
    marks
      .map((mark) => `${mark.mark}:${mark.start}-${mark.end}:${mark.href ?? ""}`)
      .sort()
      .join("|");
  return left.text === b.text && key(left.marks) === key(b.marks);
}
