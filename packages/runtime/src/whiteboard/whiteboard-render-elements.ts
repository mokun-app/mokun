/**
 * Element markup for the whiteboard renderer: one function per element kind,
 * absolutely placed from its box (and turned by its rotation). Every text is
 * escaped here; colors and sizes arrive normalized. Browser-safe.
 */

import { paperFace, textLook, type WhiteboardAlign } from "./whiteboard-design.js";
import { escapeXml } from "../utils/xml-lite.js";
import { whiteboardPageName } from "./whiteboard-page-ref.js";
import { shapePath, shapeTextBox } from "./whiteboard-shapes.js";
import {
  type WhiteboardElement,
  type WhiteboardFrame,
  type WhiteboardSpec,
  type WhiteboardText
} from "./whiteboard-spec-types.js";
import { WHITEBOARD_DEFAULT_TEXT_COLOR } from "./whiteboard-colors.js";

export function boxStyle(box: { x: number; y: number; width: number; height: number }): string {
  return `left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px`;
}

/** Box + rotation (around the box center) of an element's root node. */
function place(element: {
  box: { x: number; y: number; width: number; height: number };
  rotation?: number;
}): string {
  return `${boxStyle(element.box)}${element.rotation ? `;transform:rotate(${element.rotation}deg)` : ""}`;
}

export type WhiteboardTextMark = NonNullable<WhiteboardText["marks"]>[number];

/** One styled run of rich text: the marks active over the whole slice, in spec order. */
export interface MarkRun {
  text: string;
  marks: WhiteboardTextMark[];
}

/**
 * Split rich text at every mark boundary so overlaps compose. The one owner of
 * mark segmentation: the HTML renderer and the canvas export both read it.
 */
export function markRuns(text: WhiteboardText): MarkRun[] {
  const raw = text.text;
  const marks = (text.marks ?? []).flatMap((mark) => {
    const start = Math.max(0, Math.min(raw.length, mark.start));
    const end = Math.max(start, Math.min(raw.length, mark.end));
    return end > start ? [{ ...mark, start, end }] : [];
  });
  const boundaries = [
    ...new Set([0, raw.length, ...marks.flatMap(({ start, end }) => [start, end])])
  ].sort((a, b) => a - b);
  const runs: MarkRun[] = [];
  for (let index = 0; index < boundaries.length - 1; index += 1) {
    const start = boundaries[index]!;
    const end = boundaries[index + 1]!;
    if (end <= start) continue;
    runs.push({
      text: raw.slice(start, end),
      marks: marks.filter((mark) => mark.start <= start && mark.end >= end)
    });
  }
  return runs;
}

/** Render every marked interval, splitting at boundaries so overlaps compose. */
function applyMarks(text: WhiteboardText): string {
  let out = "";
  for (const run of markRuns(text)) {
    let span = escapeXml(run.text);
    for (const mark of run.marks) {
      switch (mark.mark) {
        case "bold":
          span = `<strong>${span}</strong>`;
          break;
        case "italic":
          span = `<em>${span}</em>`;
          break;
        case "underline":
          span = `<u>${span}</u>`;
          break;
        case "strike":
          span = `<s>${span}</s>`;
          break;
        case "link":
          span = `<a href="${escapeXml(mark.href ?? "#")}" target="_blank" rel="noopener noreferrer">${span}</a>`;
          break;
      }
    }
    out += span;
  }
  return out;
}

export function tweakById(spec: WhiteboardSpec, id: string | undefined) {
  if (!id) return undefined;
  return spec.tweaks.find((tweak) => tweak.id === id);
}

function resolvedColor(spec: WhiteboardSpec, hex: string, tweakId: string | undefined): string {
  const tweak = tweakById(spec, tweakId);
  return tweak?.kind === "color" && typeof tweak.value === "string" ? tweak.value : hex;
}

function resolvedFontSize(spec: WhiteboardSpec, size: number, tweakId: string | undefined): number {
  const tweak = tweakById(spec, tweakId);
  return tweak?.kind === "number" && typeof tweak.value === "number" ? tweak.value : size;
}

/** List items of a bullet/number text: its non-empty lines, each with its own slice of the marks. */
export function listItems(content: WhiteboardText): WhiteboardText[] {
  const items = content.text.split("\n").filter((line) => line.trim().length > 0);
  const marksFor = (start: number, end: number): WhiteboardText => ({
    text: content.text.slice(start, end),
    ...(content.marks
      ? {
          marks: content.marks.flatMap((mark) => {
            const localStart = Math.max(mark.start, start);
            const localEnd = Math.min(mark.end, end);
            return localEnd > localStart
              ? [{ ...mark, start: localStart - start, end: localEnd - start }]
              : [];
          })
        }
      : {})
  });
  let offset = 0;
  return items.map((item) => {
    const start = content.text.indexOf(item, offset);
    const end = start >= 0 ? start + item.length : offset;
    offset = Math.max(offset, end);
    return marksFor(start >= 0 ? start : 0, end);
  });
}

/** Text content → markup: escaped, marks applied, lists as ul/ol. */
export function contentMarkup(content: string | WhiteboardText): string {
  let inner: string;
  if (typeof content === "string") {
    inner = escapeXml(content).replace(/\n/g, "<br>");
  } else if (content.list === "bullet" || content.list === "number") {
    const tag = content.list === "bullet" ? "ul" : "ol";
    inner = `<${tag}>${listItems(content)
      .map((item) => `<li>${applyMarks(item)}</li>`)
      .join("")}</${tag}>`;
  } else {
    inner = applyMarks(content).replace(/\n/g, "<br>");
  }
  return inner;
}

/** Resolved type of a text element (size + color tweaks applied, then the size-aware look). */
export function textElementStyle(
  spec: WhiteboardSpec,
  frame: WhiteboardFrame | undefined,
  element: Extract<WhiteboardElement, { kind: "text" }>
): { fontSize: number; color: string } & ReturnType<typeof textLook> {
  const fontSize = resolvedFontSize(spec, element.fontSize, element.sizeTweak);
  const color = resolvedColor(spec, element.color, element.colorTweak);
  const look = textLook({
    fontSize,
    ...(spec.board.font ? { boardFont: spec.board.font } : {}),
    ...(frame?.font ? { frameFont: frame.font } : {}),
    ...(element.font ? { font: element.font } : {}),
    ...(element.lineHeight !== undefined ? { lineHeight: element.lineHeight } : {}),
    ...(element.tracking !== undefined ? { tracking: element.tracking } : {}),
    ...(element.align ? { align: element.align } : {})
  });
  return { fontSize, color, ...look };
}

/** Horizontal alignment of paper text (stickies, shape text): centered unless picked. */
export function paperTextAlign(align: WhiteboardAlign | undefined): WhiteboardAlign {
  return align ?? "center";
}

/** CSS for a picked non-center paper alignment (the paper default is centered in CSS). */
function paperAlignStyle(align: WhiteboardAlign | undefined): string {
  const resolved = paperTextAlign(align);
  return resolved === "center"
    ? ""
    : `text-align:${resolved};justify-content:${resolved === "left" ? "flex-start" : "flex-end"};`;
}

function renderTextElement(
  spec: WhiteboardSpec,
  frame: WhiteboardFrame | undefined,
  element: Extract<WhiteboardElement, { kind: "text" }>
): string {
  const inner = contentMarkup(element.content);
  const content = element.content;
  const { fontSize, color, ...look } = textElementStyle(spec, frame, element);
  // A list cannot live inside <p> — the parser hoists the <ul> and the items
  // overlap the heading above them.
  const tag =
    typeof content !== "string" && (content.list === "bullet" || content.list === "number")
      ? "div"
      : "p";
  return `<${tag} data-mokun-id="${escapeXml(element.id)}" data-mokun-kind="text" style="position:absolute;${place(element)};margin:0;font-family:${look.fontFamily};font-size:${fontSize}px;line-height:${look.lineHeight};letter-spacing:${look.tracking}em;text-align:${look.align};color:${color};">${inner}</${tag}>`;
}

/** Centered text inside a shape, laid into the shape's text box. */
function shapeTextMarkup(element: Extract<WhiteboardElement, { kind: "shape" }>): string {
  if (!element.content) return "";
  const box = shapeTextBox(element.shape, element.box.width, element.box.height);
  return (
    `<div data-mokun-shape-text style="left:${round(box.x)}px;top:${round(box.y)}px;width:${round(box.width)}px;height:${round(box.height)}px;` +
    `font-size:${element.fontSize ?? 16}px;color:${element.textColor ?? WHITEBOARD_DEFAULT_TEXT_COLOR};` +
    `${element.font ? `font-family:${paperFace(element.font, element.fontSize ?? 16)};` : ""}` +
    `${paperAlignStyle(element.align)}">` +
    `<div>${contentMarkup(element.content)}</div></div>`
  );
}

function renderShapeElement(
  spec: WhiteboardSpec,
  element: Extract<WhiteboardElement, { kind: "shape" }>
): string {
  const id = escapeXml(element.id);
  const { width, height } = element.box;
  if (element.shape === "line") {
    return (
      `<svg data-mokun-id="${id}" data-mokun-kind="shape" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" style="position:absolute;${place(element)};overflow:visible;pointer-events:none;">` +
      `<path d="${shapePath("line", width, height)}" stroke="${element.stroke}" stroke-width="${element.strokeWidth}" fill="none" stroke-linecap="round" pointer-events="stroke"/>` +
      "</svg>"
    );
  }
  const fill = resolvedColor(spec, element.fill, element.fillTweak);
  const text = shapeTextMarkup(element);
  if (element.shape === "rect" || element.shape === "roundRect" || element.shape === "ellipse") {
    const radius = element.shape === "roundRect" ? (element.radius ?? 12) : 0;
    const rx = element.shape === "ellipse" ? "50%" : `${radius}px`;
    return `<div data-mokun-id="${id}" data-mokun-kind="shape" data-mokun-shape="${element.shape}" style="position:absolute;${place(element)};box-sizing:border-box;background:${fill};border:${element.strokeWidth}px solid ${element.stroke};border-radius:${rx};">${text}</div>`;
  }
  // Outline shapes: one path in box pixels, so borders never stretch.
  const d = shapePath(element.shape, width, height, element.strokeWidth, element.radius);
  return (
    `<div data-mokun-id="${id}" data-mokun-kind="shape" data-mokun-shape="${element.shape}" style="position:absolute;${place(element)};">` +
    `<svg viewBox="0 0 ${width} ${height}" style="position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;">` +
    `<path d="${d}" fill="${fill}" stroke="${element.stroke}" stroke-width="${element.strokeWidth}" stroke-linejoin="round"/></svg>` +
    `${text}</div>`
  );
}

/** One <path> per stroke — points → SVG polyline path in board coordinates. */
export function strokePathD(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return "";
  const first = points[0]!;
  const rest = points.slice(1);
  return (
    `M ${round(first.x)} ${round(first.y)} ` +
    rest.map((point) => `L ${round(point.x)} ${round(point.y)}`).join(" ")
  );
}

export function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function renderStrokeElement(element: Extract<WhiteboardElement, { kind: "stroke" }>): string {
  const d = strokePathD(element.points);
  if (!d) return "";
  return (
    `<svg data-mokun-id="${escapeXml(element.id)}" data-mokun-kind="stroke"${element.highlight ? " data-mokun-highlight" : ""} style="position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;">` +
    `<path d="${d}" stroke="${element.color}" stroke-width="${element.width}" fill="none" stroke-linecap="round" stroke-linejoin="round"${element.highlight ? ' stroke-opacity="0.5"' : ""} pointer-events="stroke"/>` +
    "</svg>"
  );
}

function renderStickyElement(element: Extract<WhiteboardElement, { kind: "sticky" }>): string {
  return (
    `<div data-mokun-id="${escapeXml(element.id)}" data-mokun-kind="sticky" style="position:absolute;${place(element)};` +
    `background:${element.color};font-size:${element.fontSize}px;` +
    `${element.font ? `font-family:${paperFace(element.font, element.fontSize)};` : ""}` +
    `${paperAlignStyle(element.align)}">` +
    `<div data-mokun-sticky-text>${contentMarkup(element.content)}</div></div>`
  );
}

function renderImageElement(element: Extract<WhiteboardElement, { kind: "image" }>): string {
  return (
    `<img data-mokun-id="${escapeXml(element.id)}" data-mokun-kind="image" src="${escapeXml(element.src)}" ` +
    `alt="${escapeXml(element.alt ?? "")}" draggable="false" style="position:absolute;${place(element)};">`
  );
}

function renderTableElement(element: Extract<WhiteboardElement, { kind: "table" }>): string {
  const rows = element.rows
    .map((row, rowIndex) => {
      const tag = element.header && rowIndex === 0 ? "th" : "td";
      return `<tr>${row.map((cell) => `<${tag}>${escapeXml(cell).replace(/\n/g, "<br>")}</${tag}>`).join("")}</tr>`;
    })
    .join("");
  return (
    `<div data-mokun-id="${escapeXml(element.id)}" data-mokun-kind="table" style="position:absolute;${place(element)};">` +
    `<table data-mokun-table style="font-size:${element.fontSize ?? 14}px">${rows}</table></div>`
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `YYYY-MM-DD` → `Oct 3` (the page reads without a locale). */
export function shortDate(iso: string): string {
  const [, month, day] = iso.split("-").map(Number);
  return month && day ? `${MONTHS[month - 1] ?? ""} ${day}` : iso;
}

/** Up to two initials for an assignee avatar. */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function renderCardElement(element: Extract<WhiteboardElement, { kind: "card" }>): string {
  const meta =
    (element.due ? `<span data-mokun-card-due>${escapeXml(shortDate(element.due))}</span>` : "") +
    (element.assignee
      ? `<span data-mokun-card-assignee title="${escapeXml(element.assignee)}">${escapeXml(initials(element.assignee))}</span>`
      : "");
  return (
    `<div data-mokun-id="${escapeXml(element.id)}" data-mokun-kind="card" style="position:absolute;${place(element)};--card:${element.color};">` +
    `<div data-mokun-card-title>${escapeXml(element.title) || "&nbsp;"}</div>` +
    (element.text ? `<div data-mokun-card-text>${escapeXml(element.text)}</div>` : "") +
    (meta ? `<div data-mokun-card-meta>${meta}</div>` : "") +
    "</div>"
  );
}

function renderEmojiElement(element: Extract<WhiteboardElement, { kind: "emoji" }>): string {
  const size = Math.min(element.box.width, element.box.height);
  return (
    `<div data-mokun-id="${escapeXml(element.id)}" data-mokun-kind="emoji" style="position:absolute;${place(element)};` +
    `font-size:${round(size * 0.8)}px;line-height:${round(element.box.height)}px;">${escapeXml(element.emoji)}</div>`
  );
}

/** A design page: title strip over a picture the editor paints from the host's thumbnail (never markup). */
function renderPageElement(element: Extract<WhiteboardElement, { kind: "page" }>): string {
  const title = element.title ?? whiteboardPageName(element.page);
  return (
    `<div data-mokun-id="${escapeXml(element.id)}" data-mokun-kind="page" data-mokun-page="${escapeXml(element.page)}"` +
    `${element.missing ? " data-mokun-missing" : ""} style="position:absolute;${place(element)};">` +
    `<div data-mokun-page-head><span data-mokun-page-title>${escapeXml(title)}</span>` +
    `${element.device ? `<span data-mokun-page-device>${element.device}</span>` : ""}</div>` +
    `<div data-mokun-page-pic>${element.missing ? "<span data-mokun-page-note>Page removed</span>" : ""}</div></div>`
  );
}

export function renderElement(
  spec: WhiteboardSpec,
  frame: WhiteboardFrame | undefined,
  element: WhiteboardElement
): string {
  switch (element.kind) {
    case "text":
      return renderTextElement(spec, frame, element);
    case "shape":
      return renderShapeElement(spec, element);
    case "stroke":
      return renderStrokeElement(element);
    case "sticky":
      return renderStickyElement(element);
    case "image":
      return renderImageElement(element);
    case "table":
      return renderTableElement(element);
    case "card":
      return renderCardElement(element);
    case "emoji":
      return renderEmojiElement(element);
    case "page":
      return renderPageElement(element);
  }
}
