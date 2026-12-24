/**
 * Text and format operations: text in text / stickies / shapes, whole-text
 * marks and lists, and one `FormatPatch` for every
 * format control (element paint, shape outline and border, connector route
 * and ends). Pure `spec → spec`, re-normalized.
 */

import type {
  WhiteboardConnector,
  WhiteboardConnectorShape,
  WhiteboardElement,
  WhiteboardFont,
  WhiteboardShapeKind,
  WhiteboardSpec,
  WhiteboardText
} from "../whiteboard/whiteboard-spec-types.js";
import { finalize, locate } from "./commands.js";

function textOf(content: string | WhiteboardText): string {
  return typeof content === "string" ? content : content.text;
}

export type TextHolder = Extract<WhiteboardElement, { kind: "text" | "sticky" | "shape" }>;

/** Elements with editable text: text, stickies, and every shape but a line. */
export function holdsText(element: WhiteboardElement | undefined): element is TextHolder {
  return (
    element?.kind === "text" ||
    element?.kind === "sticky" ||
    (element?.kind === "shape" && element.shape !== "line")
  );
}

/** New text; whole-text marks follow the new length, partial marks drop. */
export function setText(input: WhiteboardSpec, id: string, text: string): WhiteboardSpec {
  const spec = structuredClone(input);
  const element = locate(spec, id)?.element;
  if (!holdsText(element)) return input;
  const content = element.content ?? "";
  if (textOf(content) === text) return input;
  const found = { element };
  if (typeof content === "string") {
    found.element.content = text;
  } else {
    const oldLength = content.text.length;
    const marks = (content.marks ?? [])
      .filter((mark) => mark.start === 0 && mark.end >= oldLength)
      .map((mark) => ({ ...mark, end: text.length }));
    found.element.content = { ...content, text, ...(marks.length > 0 ? { marks } : {}) };
    if (marks.length === 0) delete found.element.content.marks;
  }
  return finalize(spec);
}

/** New text with its own mark ranges (in-place rich editing); a list flag stays. */
export function setContent(
  input: WhiteboardSpec,
  id: string,
  next: { text: string; marks: NonNullable<WhiteboardText["marks"]> }
): WhiteboardSpec {
  const spec = structuredClone(input);
  const element = locate(spec, id)?.element;
  if (!holdsText(element)) return input;
  const list = typeof element.content === "object" ? element.content.list : undefined;
  element.content =
    next.marks.length > 0 || list
      ? {
          text: next.text,
          ...(list ? { list } : {}),
          ...(next.marks.length > 0 ? { marks: next.marks } : {})
        }
      : next.text;
  return finalize(spec);
}

function applyFont(
  element: { font?: WhiteboardFont },
  font: WhiteboardFont | null | undefined
): void {
  if (font === undefined) return;
  if (font === null) delete element.font;
  else element.font = font;
}

/** A whole-text link: `https://…` (a bare domain gets https), or undefined to remove. */
export function normalizeHref(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const href = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return /^https:\/\/[^\s]+$/i.test(href) ? href : undefined;
}

/** Link (or unlink) the whole text of each selected text holder; other marks stay. */
export function setLink(
  input: WhiteboardSpec,
  ids: string[],
  href: string | undefined
): WhiteboardSpec {
  const spec = structuredClone(input);
  for (const id of ids) {
    const element = locate(spec, id)?.element;
    if (!holdsText(element) || !element.content) continue;
    const content = element.content;
    const rich: WhiteboardText = typeof content === "string" ? { text: content } : { ...content };
    const marks = (rich.marks ?? []).filter((mark) => mark.mark !== "link");
    if (href && rich.text.length > 0)
      marks.push({ start: 0, end: rich.text.length, mark: "link", href });
    if (marks.length > 0) rich.marks = marks;
    else delete rich.marks;
    element.content = rich;
  }
  return finalize(spec);
}

/** First link in a text holder (what the link editor shows). */
export function linkOf(element: WhiteboardElement | undefined): string | undefined {
  if (!holdsText(element) || !element.content || typeof element.content === "string")
    return undefined;
  return element.content.marks?.find((mark) => mark.mark === "link")?.href;
}

export interface FormatPatch {
  color?: string;
  fontSize?: number;
  align?: "left" | "center" | "right";
  /** Shape border. */
  stroke?: string;
  strokeWidth?: number;
  /** Swap a shape's outline (Miro's shape switcher); lines stay lines. */
  shapeKind?: WhiteboardShapeKind;
  /** Ink of the text inside a shape. */
  textColor?: string;
  /** Type face of text, sticky, or shape text; null goes back to the default. */
  font?: WhiteboardFont | null;
  connectorStyle?: WhiteboardConnector["style"];
  connectorShape?: WhiteboardConnectorShape;
  connectorWidth?: number;
  connectorDash?: boolean;
}

/** Connector fields at their default are left out, as the normalizer writes them. */
function formatConnector(connector: WhiteboardConnector, patch: FormatPatch): void {
  if (patch.color) connector.color = patch.color;
  if (patch.connectorStyle) connector.style = patch.connectorStyle;
  if (patch.connectorShape) {
    if (patch.connectorShape === "curved") delete connector.shape;
    else connector.shape = patch.connectorShape;
  }
  if (patch.connectorWidth !== undefined) {
    if (patch.connectorWidth === 2) delete connector.width;
    else connector.width = patch.connectorWidth;
  }
  if (patch.connectorDash !== undefined) {
    if (patch.connectorDash) connector.dash = true;
    else delete connector.dash;
  }
}

/** One "color" means the visible color of each kind (text ink, paper, fill, pen). */
export function formatItems(
  input: WhiteboardSpec,
  ids: string[],
  patch: FormatPatch
): WhiteboardSpec {
  const spec = structuredClone(input);
  for (const id of ids) {
    const connector = (spec.connectors ?? []).find((item) => item.id === id);
    if (connector) {
      formatConnector(connector, patch);
      delete connector.derived;
      continue;
    }
    const found = locate(spec, id);
    if (!found) continue;
    const element = found.element;
    switch (element.kind) {
      case "text":
        applyFont(element, patch.font);
        if (patch.color) {
          element.color = patch.color;
          delete element.colorTweak;
        }
        if (patch.fontSize) {
          element.fontSize = patch.fontSize;
          delete element.sizeTweak;
        }
        if (patch.align) element.align = patch.align;
        break;
      case "sticky":
        applyFont(element, patch.font);
        if (patch.color) element.color = patch.color;
        if (patch.fontSize) element.fontSize = patch.fontSize;
        if (patch.align) element.align = patch.align;
        break;
      case "card":
        if (patch.color) element.color = patch.color;
        break;
      case "shape":
        if (patch.color) {
          if (element.shape === "line") element.stroke = patch.color;
          else {
            element.fill = patch.color;
            delete element.fillTweak;
          }
        }
        if (patch.stroke) element.stroke = patch.stroke;
        if (patch.strokeWidth !== undefined) element.strokeWidth = patch.strokeWidth;
        if (element.shape === "line") break;
        if (patch.shapeKind && patch.shapeKind !== "line") element.shape = patch.shapeKind;
        if (patch.fontSize) element.fontSize = patch.fontSize;
        if (patch.textColor) element.textColor = patch.textColor;
        applyFont(element, patch.font);
        if (patch.align) element.align = patch.align;
        break;
      case "stroke":
        if (patch.color) element.color = patch.color;
        break;
      case "image":
        break;
    }
  }
  return finalize(spec);
}

type Mark = "bold" | "italic" | "underline" | "strike";

/** Whole-text mark toggle across the selected text and stickies. */
export function toggleMark(input: WhiteboardSpec, ids: string[], mark: Mark): WhiteboardSpec {
  const spec = structuredClone(input);
  for (const id of ids) {
    const found = locate(spec, id);
    if (!found || !holdsText(found.element)) continue;
    const content = found.element.content ?? "";
    const rich: WhiteboardText = typeof content === "string" ? { text: content } : { ...content };
    const marks = rich.marks ?? [];
    const whole = marks.find(
      (item) => item.mark === mark && item.start === 0 && item.end >= rich.text.length
    );
    rich.marks = whole
      ? marks.filter((item) => item !== whole)
      : [...marks, { start: 0, end: rich.text.length, mark }];
    if (rich.marks.length === 0) delete rich.marks;
    found.element.content = rich;
  }
  return finalize(spec);
}

export function setList(
  input: WhiteboardSpec,
  ids: string[],
  list: "bullet" | "number"
): WhiteboardSpec {
  const spec = structuredClone(input);
  for (const id of ids) {
    const found = locate(spec, id);
    if (!found || !holdsText(found.element)) continue;
    const content = found.element.content ?? "";
    const rich: WhiteboardText = typeof content === "string" ? { text: content } : { ...content };
    if (rich.list === list) delete rich.list;
    else rich.list = list;
    found.element.content = rich;
  }
  return finalize(spec);
}

export function hasMark(element: WhiteboardElement, mark: Mark): boolean {
  if (!holdsText(element)) return false;
  const content = element.content;
  if (content === undefined || typeof content === "string") return false;
  return (content.marks ?? []).some(
    (item) => item.mark === mark && item.start === 0 && item.end >= content.text.length
  );
}
